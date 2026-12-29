// 画面だけの Worker の入口。`tasuki build-cloudflare` が作る studio.js から使う
import { createStudioApi } from "@tasuki/studio/server/api.ts";
import { ASSETS, addStudioPages } from "@tasuki/studio/server/pages.ts";
import { Hono } from "hono";
import { AccessKeysError, accessVerifier } from "./access.ts";
import { d1History } from "./history-d1.ts";
import type { StudioEnv } from "./platform.ts";
import { nextRuns } from "./schedule.ts";
import { staticStore } from "./static-store.ts";

type Verify = (token: string) => Promise<void>;

/** Access の設定が無いか読めなければ null（画面を開かせない） */
function verifierFrom(env: StudioEnv, send: typeof fetch): Verify | null {
  const { ACCESS_TEAM_DOMAIN = "", ACCESS_AUD = "" } = env;
  if (!URL.canParse(ACCESS_TEAM_DOMAIN) || ACCESS_AUD === "") {
    return null;
  }
  return accessVerifier(ACCESS_TEAM_DOMAIN, ACCESS_AUD, send);
}

/**
 * 同梱した定義と D1 の履歴を見るだけの画面。編集もテスト実行もできない。
 * Access の設定が外れても中身を見せないよう、どのリクエスト（画面のファイルも）でも JWT を確かめる
 */
export function createStudio(sources: Record<string, string>, send: typeof fetch = fetch) {
  const store = staticStore(sources);
  // 取ってきた鍵を次のリクエストでも使えるよう、起動している間は同じものを使う
  let verifyAccess: Verify | null = null;

  return {
    async fetch(request: Request, env: StudioEnv): Promise<Response> {
      verifyAccess ??= verifierFrom(env, send);
      if (verifyAccess === null) {
        console.error("[studio] ACCESS_TEAM_DOMAIN と ACCESS_AUD が無いので開かない");
        return new Response("Cloudflare Access が未設定", { status: 503 });
      }
      try {
        await verifyAccess(request.headers.get("cf-access-jwt-assertion") ?? "");
      } catch (error) {
        if (error instanceof AccessKeysError) {
          return new Response("Cloudflare Access の鍵を取れない", { status: 503 });
        }
        // message にはトークンが入ることがあるので、種類だけを残す
        console.warn(`[studio] 断った: ${(error as Error).name}`);
        return new Response("Cloudflare Access でログインしていない", { status: 403 });
      }
      const workflows = await store.workflows();
      const app = new Hono();
      app.route(
        "/api",
        createStudioApi({
          store,
          history: d1History(env.DB),
          run: null,
          jobs() {
            return nextRuns(workflows);
          },
          // Slack を受けるのは別の Worker なので、ここからは分からない
          slackConnected() {
            return null;
          },
          readOnly: true,
        }),
      );
      app.get(`${ASSETS}/*`, function (c) {
        return env.ASSETS.fetch(c.req.raw);
      });
      addStudioPages(app);
      return app.fetch(request);
    },
  };
}
