import { RejectedError, type SlackPoster } from "@tasuki/core/workflow/engine.ts";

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
        throw new RejectedError(`Slack に投稿できなかった: ${body.error ?? response.status}`);
      }
      return { channel: body.channel ?? channel, ts: body.ts ?? "" };
    },
  };
}
