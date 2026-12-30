import { RejectedError, type SlackPoster } from "@tasuki/core/workflow/engine.ts";

const SERVER_ERRORS = new Set([
  "",
  "fatal_error",
  "internal_error",
  "request_timeout",
  "service_unavailable",
]);

type Reply = { ok: boolean; error?: string; channel?: string; ts?: string };

/** Bolt を持たない Worker から、Web API で投稿し、投稿を書き換える */
export function slackPoster(token: string, send: typeof fetch): SlackPoster {
  async function call(method: string, args: object, failed: string): Promise<Reply> {
    const response = await send(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(args),
    });
    const body = (await response.json()) as Reply;
    if (!body.ok) {
      const reason = body.error ?? "";
      const message = `${failed}: ${reason || response.status}`;
      // Slack の中で起きたエラーでは、投稿だけ済んでいることがある
      const unsure = response.status >= 500 || SERVER_ERRORS.has(reason);
      throw unsure ? new Error(message) : new RejectedError(message);
    }
    return body;
  }
  return {
    async postMessage({ threadTs, ...message }) {
      const args = { ...message, ...(threadTs === undefined ? {} : { thread_ts: threadTs }) };
      const body = await call("chat.postMessage", args, "Slack に投稿できなかった");
      return { channel: body.channel ?? message.channel, ts: body.ts ?? "" };
    },
    async updateMessage(update) {
      await call("chat.update", update, "Slack の投稿を書き換えられなかった");
    },
  };
}
