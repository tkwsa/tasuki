import { logEvent } from "../log.ts";
import type { RunResult } from "../workflow/engine.ts";
import type { Job } from "./job.ts";
import type { JobStore } from "./job-store.ts";

const RENEW_MS = 60 * 1000;

/**
 * 取った Job を動かし、終わったことを残す。動いているあいだは期限を延ばし続ける。
 * 残せなくても投げない（投げるとキューが送り直す）。残せなかった Job は、期限のあとで履歴に合わせて閉じられる
 */
export async function runClaimed(
  jobs: JobStore,
  { id: jobId, workflowId, source }: Job,
  attempt: string,
  run: () => Promise<RunResult>,
): Promise<RunResult> {
  function report(error: unknown): void {
    const { message } = error as Error;
    logEvent("error", "job.state_failed", { jobId, workflowId, source, error: message });
  }
  const timer = setInterval(function renew() {
    jobs.renew(jobId, attempt).catch(report);
  }, RENEW_MS);
  try {
    const result = await run();
    await jobs.finish(jobId, attempt, result.status).catch(report);
    return result;
  } finally {
    clearInterval(timer);
  }
}

/** 途中で切れた Job を、起動したときと決まった間隔で探す。プロセスを終わらせるのは妨げない */
export function watchInterrupted(jobs: JobStore): void {
  function sweep(): void {
    jobs.sweep().catch(function report(error: unknown) {
      logEvent("error", "job.sweep_failed", { error: (error as Error).message });
    });
  }
  sweep();
  setInterval(sweep, RENEW_MS).unref();
}
