import type { JsonObject, Workflow } from "../schema.ts";
import type { RunOptions, RunResult, Sequence, StepResult } from "./result.ts";

type Finished = Sequence & { onError: StepResult[] | undefined; cancelled: boolean };

/** 動かし終えたステップの結果から、1 回の実行の結果を作る */
export function runResult(
  workflow: Workflow,
  trigger: JsonObject,
  options: RunOptions,
  startedAt: Date,
  { results, error, stoppedBy, onError, cancelled }: Finished,
): RunResult {
  const unknown = results.some(function (step) {
    return step.unknown === true;
  });
  return {
    id: options.id ?? crypto.randomUUID(),
    workflowId: workflow.id,
    workflowName: workflow.name,
    ...(workflow.version === undefined ? {} : { workflowVersion: workflow.version }),
    mode: options.mode,
    ...(options.mode === "test" && options.simulate ? { simulated: true as const } : {}),
    source: options.source,
    status: error === undefined ? "succeeded" : "failed",
    ...(error !== undefined && cancelled ? { cause: "cancelled" as const } : {}),
    ...(unknown ? { cause: "unknown-outcome" as const } : {}),
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    trigger,
    steps: results,
    ...(error === undefined ? {} : { error: { stepId: error.stepId, message: error.message } }),
    ...(stoppedBy === undefined ? {} : { stoppedBy }),
    ...(onError === undefined ? {} : { onError }),
  };
}
