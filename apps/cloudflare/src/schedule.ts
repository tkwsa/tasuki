import { enqueueScheduled } from "@tasuki/core/jobs/enqueue-scheduled.ts";
import type { Job, JobQueue } from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { scheduleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { Cron } from "croner";

const MINUTE_MS = 60_000;

/** 毎分の Cron Trigger から呼び、その分に動かす定期実行を返す。同じ分が 2 回届いても、同じ id の Job になる */
export async function dueJobs(workflows: Workflow[], scheduledTime: number): Promise<Job[]> {
  const at = new Date(Math.floor(scheduledTime / MINUTE_MS) * MINUTE_MS);
  const jobs: Job[] = [];
  for (const { id, trigger } of workflows) {
    if (trigger.type !== "schedule") {
      continue;
    }
    const cron = new Cron(trigger.cron, { timezone: trigger.timezone, paused: true });
    if (cron.match(at)) {
      jobs.push({
        id: await jobId("schedule", at.toISOString(), id),
        workflowId: id,
        trigger: scheduleInput(trigger, at),
        source: "schedule",
      });
    }
  }
  return jobs;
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

/** 積む。1 件が積めなくてもほかは積む */
export async function enqueueDue(queue: JobQueue, jobs: Job[]): Promise<void> {
  const results = await Promise.allSettled(
    jobs.map(function (job) {
      return enqueueScheduled(queue, job);
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[schedule] 積めなかった:", result.reason);
    }
  }
}
