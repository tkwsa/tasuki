import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { JsonObject, Workflow } from "@tasuki/core/workflow/schema.ts";

/**
 * 当たったワークフローを全部積む。積めなかったものはログに残して数を返す（投げると Slack に失敗を返し、
 * 送り直しで積めていた分までもう一度動くので、受け口は ack を必ず返す）
 */
export async function enqueueAll(
  queue: JobQueue,
  workflows: Workflow[],
  trigger: JsonObject,
  replyUrl?: string,
): Promise<number> {
  const reply = replyUrl === undefined ? {} : { replyUrl };
  const results = await Promise.allSettled(
    workflows.map(function (workflow) {
      return queue.enqueue({ workflowId: workflow.id, trigger, source: "slack", ...reply });
    }),
  );
  let failed = 0;
  for (const result of results) {
    if (result.status === "rejected") {
      failed += 1;
      console.error("[slack] 積めなかった:", result.reason);
    }
  }
  return failed;
}
