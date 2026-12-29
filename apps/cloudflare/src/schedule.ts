import type { Job } from "@tasuki/core/jobs/job.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { scheduleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { Cron } from "croner";
import type { JobsBinding } from "./platform.ts";

const MINUTE_MS = 60_000;

/** id は「どの分の、どのワークフローか」で決まる。同じ分が 2 回届いても、同じ id になる */
type ScheduledJob = { id: string; params: Job };

/** 毎分の Cron Trigger から呼び、その分に動かす定期実行を返す */
export function dueJobs(workflows: Workflow[], scheduledTime: number): ScheduledJob[] {
  const minute = Math.floor(scheduledTime / MINUTE_MS);
  const at = new Date(minute * MINUTE_MS);
  return workflows.flatMap(function ({ id, trigger }): ScheduledJob[] {
    if (trigger.type !== "schedule") {
      return [];
    }
    const cron = new Cron(trigger.cron, { timezone: trigger.timezone, paused: true });
    const params: Job = { workflowId: id, trigger: scheduleInput(trigger, at), source: "schedule" };
    return cron.match(at) ? [{ id: `cron-${minute}-${id}`, params }] : [];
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

/** 積む。もう積んである id は飛ばし、1 件が積めなくてもほかは積む */
export async function enqueueScheduled(binding: JobsBinding, jobs: ScheduledJob[]): Promise<void> {
  const results = await Promise.allSettled(
    jobs.map(function (job) {
      return binding.create(job);
    }),
  );
  for (const result of results) {
    if (result.status === "rejected" && !String(result.reason).includes("already_exists")) {
      console.error("[schedule] 積めなかった:", result.reason);
    }
  }
}
