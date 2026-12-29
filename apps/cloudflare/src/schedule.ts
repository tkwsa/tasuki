import type { Job, JobQueue } from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { scheduleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { Cron } from "croner";

const MINUTE_MS = 60_000;

/** 毎分の Cron Trigger から呼び、その分に動かす定期実行を返す。同じ分が 2 回届いても、同じ id の Job になる */
export function dueJobs(workflows: Workflow[], scheduledTime: number): Job[] {
  const minute = Math.floor(scheduledTime / MINUTE_MS);
  const at = new Date(minute * MINUTE_MS);
  return workflows.flatMap(function ({ id, trigger }): Job[] {
    if (trigger.type !== "schedule") {
      return [];
    }
    const cron = new Cron(trigger.cron, { timezone: trigger.timezone, paused: true });
    if (!cron.match(at)) {
      return [];
    }
    return [
      {
        id: jobId("schedule", at.toISOString(), id),
        workflowId: id,
        trigger: scheduleInput(trigger, at),
        source: "schedule",
      },
    ];
  });
}

/** 画面に出す、定期実行の次の時刻 */
export function nextRuns(workflows: Workflow[]): { workflowId: string; nextRun: Date | null }[] {
  return workflows.flatMap(function ({ id, trigger }) {
    if (trigger.type !== "schedule") {
      return [];
    }
    const cron = new Cron(trigger.cron, { timezone: trigger.timezone, paused: true });
    return [{ workflowId: id, nextRun: cron.nextRun() }];
  });
}

/** 積む。1 件が積めなくてもほかは積む。同じ分はもう起きないので、積めなければ 1 回だけやり直す（同じ id なので重ならない） */
export async function enqueueScheduled(queue: JobQueue, jobs: Job[]): Promise<void> {
  const results = await Promise.allSettled(
    jobs.map(function (job) {
      return queue.enqueue(job).catch(function retry() {
        return queue.enqueue(job);
      });
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[schedule] 積めなかった:", result.reason);
    }
  }
}
