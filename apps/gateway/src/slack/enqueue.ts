import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import type { JsonObject, Workflow } from "@tasuki/core/workflow/schema.ts";

/**
 * 当たったワークフローを全部積む。1 件が積めなくてもほかは積み、積めなかったものはログに残して数を返す。
 * eventKey が同じなら Job の id も同じなので、同じイベントでもう一度呼んでも、積めていた分は重ならない
 */
export async function enqueueAll(
  queue: JobQueue,
  eventKey: string | undefined,
  workflows: Workflow[],
  trigger: JsonObject,
  replyUrl?: string,
): Promise<number> {
  const reply = replyUrl === undefined ? {} : { replyUrl };
  const results = await Promise.allSettled(
    workflows.map(async function (workflow) {
      return queue.enqueue({
        id: await jobId("slack", eventKey, workflow.id),
        workflowId: workflow.id,
        trigger,
        source: "slack",
        ...reply,
      });
    }),
  );
  let failed = 0;
  for (const [index, result] of results.entries()) {
    if (result.status === "rejected") {
      failed += 1;
      console.error("[slack] 積めなかった:", result.reason);
    } else if (result.value === "duplicate") {
      console.info(`[slack] もう積んであるので飛ばす: ${workflows[index]?.id} (${eventKey})`);
    }
  }
  return failed;
}
