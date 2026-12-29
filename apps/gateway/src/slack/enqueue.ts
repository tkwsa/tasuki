import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import type { JsonObject, Workflow } from "@tasuki/core/workflow/schema.ts";
import { queuedVersion } from "@tasuki/core/workflow/version.ts";

/**
 * 当たったワークフローを全部積む。1 件が積めなくてもほかは積み、積めなかった数を返す（理由は loggedQueue がログに残す）。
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
        ...queuedVersion(workflow),
        trigger,
        source: "slack",
        ...reply,
      });
    }),
  );
  return results.filter(function (result) {
    return result.status === "rejected";
  }).length;
}
