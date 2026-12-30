import type { EnqueueResult, Job, JobQueue } from "@tasuki/core/jobs/job.ts";
import type { JobsBinding } from "./platform.ts";

/** durable なら、ステップごとに結果を残して動かす。instance ごとに積むときに決め、途中で設定を変えても動かし方を変えない */
export type InstanceJob = Job & { durable?: true };

/**
 * Workflows に積むキュー。instance の id を Job の id にするので、同じ Job は 1 回しか作られない
 * （終わったあとも、履歴の保持期間（無料プランは 3 日）のあいだは同じ id を断る）
 */
export function workflowsQueue(
  binding: JobsBinding,
  isDurable: (job: Job) => Promise<boolean>,
): JobQueue {
  return {
    async enqueue(job: Job): Promise<EnqueueResult> {
      try {
        const params: InstanceJob = (await isDurable(job)) ? { ...job, durable: true } : job;
        await binding.create({ id: job.id, params });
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
