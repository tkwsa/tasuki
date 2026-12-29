import type { RunCause, RunResult } from "../workflow/engine.ts";
import type { Job } from "./job.ts";

type Known = {
  startedAt: string;
  workflowName?: string | undefined;
  /** 動かした定義の版（動かさなかったときは、積んだときの版）。分からなければ書かない */
  version: string | undefined;
};

/** エンジンが結果を残せなかった Job の、失敗の記録。id は Job と同じなので、残し直しても 1 件のまま */
export function failedRun(
  job: Job,
  cause: RunCause,
  message: string,
  { startedAt, workflowName, version }: Known,
): RunResult {
  return {
    id: job.id,
    workflowId: job.workflowId,
    workflowName: workflowName ?? job.workflowId,
    ...(version === undefined ? {} : { workflowVersion: version }),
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
