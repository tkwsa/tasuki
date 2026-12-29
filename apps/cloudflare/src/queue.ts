import type { EnqueueResult, Job, JobQueue } from "@tasuki/core/jobs/job.ts";
import type { JobsBinding } from "./platform.ts";

/**
 * Workflows に積むキュー。instance の id を Job の id にするので、同じ Job は 1 回しか作られない
 * （終わったあとも、履歴の保持期間（無料プランは 3 日）のあいだは同じ id を断る）
 */
export function workflowsQueue(binding: JobsBinding): JobQueue {
  return {
    async enqueue(job: Job): Promise<EnqueueResult> {
      try {
        await binding.create({ id: job.id, params: job });
        return "queued";
      } catch (error) {
        if (String(error).includes("already_exists")) {
          return "duplicate";
        }
        throw error;
      }
    },
  };
}
