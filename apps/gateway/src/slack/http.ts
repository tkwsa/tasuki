import { createHmac } from "node:crypto";
import { logEvent } from "@tasuki/core/log.ts";
import { safeEqual } from "@tasuki/core/safe-equal.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { OnClick } from "./approval-click.ts";
import type { SlackDispatch } from "./dispatch.ts";
import type { SlackCommand, SlackPost, SlackSelf } from "./payload.ts";

const MAX_BODY_BYTES = 1024 * 1024;
// 盗み見た配信を後から送り直されないよう、これより古いものは断る（Slack の推奨と同じ 5 分）
const MAX_AGE_SECONDS = 300;

type Payload =
  | { type: "url_verification"; challenge: string }
  | {
      type: "event_callback";
      event_id?: string;
      event: { type: string } & SlackPost;
      authorizations?: { user_id?: string }[];
    };

type Deps = {
  signingSecret: string;
  dispatch: SlackDispatch;
  /** 自分の bot id。bot の投稿が届いたときだけ引く */
  botId: () => Promise<string | undefined>;
  onClick?: OnClick;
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

/** Bolt を使わずに Slack の HTTP（コマンドと Events API）を受ける。積み終えてから応答し、積めなければ 500 を返す */
export function createSlackHttpApp({ signingSecret, dispatch, botId, onClick }: Deps): Hono {
  const app = new Hono();
  app.post("/slack/events", bodyLimit({ maxSize: MAX_BODY_BYTES }), async function (c) {
    const body = await c.req.text();
    const { headers } = c.req.raw;
    if (!verifySlackSignature(body, headers, signingSecret, Date.now() / 1000)) {
      logEvent("warn", "request.rejected", { source: "slack", reason: "bad signature" });
      return c.json({ error: "bad signature" }, 401);
    }
    if (headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") === true) {
      const form = Object.fromEntries(new URLSearchParams(body));
      if (form.payload !== undefined) {
        await onClick?.(JSON.parse(form.payload));
      }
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
      const retry = Number(headers.get("x-slack-retry-num") ?? 0) > 0;
      const delivery = { eventId: payload.event_id, retry };
      const self: SlackSelf = { botUserId: payload.authorizations?.[0]?.user_id };
      if (event.bot_id !== undefined) {
        self.botId = await botId();
      }
      if (event.type === "message") {
        await dispatch.message(event, self, delivery);
      } else if (event.type === "app_mention") {
        await dispatch.mention(event, self, delivery);
      }
    }
    return c.body(null, 200);
  });
  return app;
}
