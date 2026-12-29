import type { RunCause, RunResult } from "../workflow/engine.ts";
import type { Job } from "./job.ts";

/** エンジンが結果を残せなかった Job の、失敗の記録。id は Job と同じなので、残し直しても 1 件のまま */
export function failedRun(
  job: Job,
  cause: RunCause,
  message: string,
  { startedAt, workflowName }: { startedAt: string; workflowName?: string | undefined },
): RunResult {
  return {
    id: job.id,
    workflowId: job.workflowId,
    workflowName: workflowName ?? job.workflowId,
    ...(job.version === undefined ? {} : { workflowVersion: job.version }),
    mode: "live",
    source: job.source,
    status: "failed",
    cause,
    startedAt,
    finishedAt: new Date().toISOString(),
    trigger: job.trigger,
    steps: [],
    error: { stepId: "-", message },
  };
}
