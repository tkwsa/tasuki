import type { Job } from "@tasuki/core/jobs/job.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { scheduleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { Cron } from "croner";

const MINUTE_MS = 60_000;

/** 毎分の Cron Trigger から呼び、その分に動かす定期実行を返す */
export function dueJobs(workflows: Workflow[], scheduledTime: number): Job[] {
  const at = new Date(Math.floor(scheduledTime / MINUTE_MS) * MINUTE_MS);
  return workflows.flatMap(function ({ id, trigger }): Job[] {
    if (trigger.type !== "schedule") {
      return [];
    }
    const cron = new Cron(trigger.cron, { timezone: trigger.timezone, paused: true });
    return cron.match(at)
      ? [{ workflowId: id, trigger: scheduleInput(trigger, at), source: "schedule" }]
      : [];
  });
}
