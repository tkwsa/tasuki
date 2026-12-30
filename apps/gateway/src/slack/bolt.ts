import { App, LogLevel } from "@slack/bolt";
import type { SlackPoster, SlackUpdate } from "@tasuki/core/workflow/engine.ts";
import type { SlackConfig } from "./config.ts";

export type BoltApp = {
  app: App;
  poster: SlackPoster;
  /** Slack から受け始める。終わったら接続のしかたを表す文を返す */
  start: () => Promise<string>;
};

/**
 * socket: Socket Mode で動かす。公開 URL なしで手元から Slack につながる。
 * http: Events API で受ける。署名を Bolt が検証し、キューに積み終えてから応答する（3 秒以内）。
 * トークンの検証は init() まで遅らせる（コンストラクタで検証すると、失敗が捕まえられずにプロセスが落ちる）
 */
export function createBoltApp(config: SlackConfig): BoltApp {
  const app =
    config.mode === "socket"
      ? new App({
          token: config.botToken,
          appToken: config.appToken,
          socketMode: true,
          deferInitialization: true,
          logLevel: LogLevel.INFO,
        })
      : new App({
          token: config.botToken,
          signingSecret: config.signingSecret,
          // 積み終えてから応答する（Cloud Run は応答したあと CPU を絞るので、先に応答すると積む前に止まる）
          processBeforeResponse: true,
          deferInitialization: true,
          logLevel: LogLevel.INFO,
        });
  const poster: SlackPoster = {
    async postMessage({ channel, text, threadTs, blocks }) {
      const args = { channel, text, thread_ts: threadTs, ...(blocks && { blocks }) };
      const result = await app.client.chat.postMessage(
        args as Parameters<typeof app.client.chat.postMessage>[0],
      );
      return { channel: result.channel ?? channel, ts: result.ts ?? "" };
    },
    async updateMessage(update: SlackUpdate) {
      await app.client.chat.update(update as Parameters<typeof app.client.chat.update>[0]);
    },
  };
  async function start(): Promise<string> {
    await app.init();
    if (config.mode === "socket") {
      await app.start();
      return "Socket Mode で接続した";
    }
    await app.start({ port: config.port, host: config.host });
    return `http://${config.host}:${config.port}/slack/events で受ける`;
  }
  return { app, poster, start };
}
