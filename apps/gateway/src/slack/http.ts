import { createHmac } from "node:crypto";
import { safeEqual } from "@tasuki/core/safe-equal.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SlackCommand, SlackDispatch, SlackPost, SlackSelf } from "./dispatch.ts";
import { isDuplicateDelivery } from "./match.ts";

const MAX_BODY_BYTES = 1024 * 1024;
// 盗み見た配信を後から送り直されないよう、これより古いものは断る（Slack の推奨と同じ 5 分）
const MAX_AGE_SECONDS = 300;

type Payload =
  | { type: "url_verification"; challenge: string }
  | {
      type: "event_callback";
      event: { type: string } & SlackPost;
      authorizations?: { user_id?: string }[];
    };

type Deps = {
  signingSecret: string;
  dispatch: SlackDispatch;
  /** 自分の bot id。bot の投稿が届いたときだけ引く */
  botId: () => Promise<string | undefined>;
};

/** Slack の署名（v0=<hex>）と時刻を確かめる */
export function verifySlackSignature(
  body: string,
  headers: Headers,
  secret: string,
  nowSeconds: number,
): boolean {
  const timestamp = headers.get("x-slack-request-timestamp") ?? "";
  if (!/^\d+$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > MAX_AGE_SECONDS) {
    return false;
  }
  const digest = createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
  return safeEqual(headers.get("x-slack-signature") ?? undefined, `v0=${digest}`);
}

/** Bolt を使わずに Slack の HTTP（コマンドと Events API）を受ける。積み終えてから応答する */
export function createSlackHttpApp({ signingSecret, dispatch, botId }: Deps): Hono {
  const app = new Hono();
  app.post("/slack/events", bodyLimit({ maxSize: MAX_BODY_BYTES }), async function (c) {
    const body = await c.req.text();
    const { headers } = c.req.raw;
    if (!verifySlackSignature(body, headers, signingSecret, Date.now() / 1000)) {
      return c.json({ error: "bad signature" }, 401);
    }
    const retryNum = Number(headers.get("x-slack-retry-num") ?? 0);
    if (isDuplicateDelivery(retryNum, headers.get("x-slack-retry-reason") ?? undefined)) {
      return c.body(null, 200);
    }
    if (headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") === true) {
      const form = Object.fromEntries(new URLSearchParams(body));
      if (form.command === undefined) {
        return c.body(null, 200);
      }
      const text = await dispatch.command(form as SlackCommand);
      return text === undefined
        ? c.body(null, 200)
        : c.json({ response_type: "ephemeral", text }, 200);
    }
    const payload = JSON.parse(body) as Payload;
    if (payload.type === "url_verification") {
      return c.json({ challenge: payload.challenge });
    }
    if (payload.type === "event_callback") {
      const { event } = payload;
      const self: SlackSelf = { botUserId: payload.authorizations?.[0]?.user_id };
      if (event.bot_id !== undefined) {
        self.botId = await botId();
      }
      if (event.type === "message") {
        await dispatch.message(event, self);
      } else if (event.type === "app_mention") {
        await dispatch.mention(event, self);
      }
    }
    return c.body(null, 200);
  });
  return app;
}
