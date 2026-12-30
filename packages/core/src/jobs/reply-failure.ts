import { logEvent } from "../log.ts";
import type { RunResult } from "../workflow/engine.ts";
import type { Job } from "./job.ts";
import { failureReplies } from "./replies.ts";

// 失敗を返してよい先。積まれた内容が偽物でも、ほかの宛先へは送らない
const REPLY_URL_PREFIX = "https://hooks.slack.com/";

export function isReplyUrl(url: string | undefined): url is string {
  return url?.startsWith(REPLY_URL_PREFIX) === true;
}

/**
 * コマンドで動かした実行の失敗を、本人に返す。
 * 返せなくても投げない（Job の失敗にすると、キューが送り直してワークフローがもう一度動く）
 */
export async function replyFailure(job: Job, run: RunResult, send: typeof fetch): Promise<void> {
  const { id: jobId, workflowId, source, replyUrl } = job;
  if (!isReplyUrl(replyUrl)) {
    return;
  }
  for (const text of failureReplies([run])) {
    await send(replyUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response_type: "ephemeral", text }),
    }).catch(function report(error: unknown) {
      const { message } = error as Error;
      logEvent("error", "job.reply_failed", { jobId, workflowId, source, error: message });
    });
  }
}
