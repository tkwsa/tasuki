import { RejectedError, type SlackPoster } from "@tasuki/core/workflow/engine.ts";

const SERVER_ERRORS = new Set([
  "",
  "fatal_error",
  "internal_error",
  "request_timeout",
  "service_unavailable",
]);

/** Bolt を持たない Worker から、Web API の chat.postMessage で投稿する */
export function slackPoster(token: string, send: typeof fetch): SlackPoster {
  return {
    async postMessage({ channel, text, threadTs }) {
      const response = await send("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          channel,
          text,
          ...(threadTs === undefined ? {} : { thread_ts: threadTs }),
        }),
      });
      const body = (await response.json()) as {
        ok: boolean;
        error?: string;
        channel?: string;
        ts?: string;
      };
      if (!body.ok) {
        const reason = body.error ?? "";
        const message = `Slack に投稿できなかった: ${reason || response.status}`;
        // Slack の中で起きたエラーでは、投稿だけ済んでいることがある
        const unsure = response.status >= 500 || SERVER_ERRORS.has(reason);
        throw unsure ? new Error(message) : new RejectedError(message);
      }
      return { channel: body.channel ?? channel, ts: body.ts ?? "" };
    },
  };
}
