import { createHmac } from "node:crypto";

/** Slack と同じ署名を付けて /smoke コマンドを送る */
export async function slackCommand(base: string, secret: string): Promise<Response> {
  const body = new URLSearchParams({
    command: "/smoke",
    text: "hi",
    user_id: "U1",
    channel_id: "C1",
    response_url: "",
    trigger_id: "smoke",
  }).toString();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
  return fetch(`${base}/slack/events`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": `v0=${digest}`,
    },
    body,
  });
}
