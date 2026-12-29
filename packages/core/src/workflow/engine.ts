import { isCancelled } from "./engine/cancel.ts";
import type { RunDebug } from "./engine/debug.ts";
import type { EngineDeps } from "./engine/deps.ts";
import { redactor } from "./engine/redact.ts";
import type { RunMode, RunResult, RunSource } from "./engine/result.ts";
import { type Runtime, rootContext } from "./engine/runtime.ts";
import { runSequence } from "./engine/sequence.ts";
import type { JsonObject, Workflow } from "./schema.ts";

export { MAX_WORKFLOW_DEPTH } from "./engine/call.ts";
export type { RunDebug, RunEvent } from "./engine/debug.ts";
export {
  dryRunSlack,
  dryRunSleep,
  type EngineDeps,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
  type PostedMessage,
  type SlackMessage,
  type SlackPoster,
  type Sleep,
} from "./engine/deps.ts";
export type {
  RunMode,
  RunResult,
  RunSource,
  SkipCause,
  StepResult,
  StepStatus,
} from "./engine/result.ts";
export { MAX_STEPS_PER_RUN } from "./engine/sequence.ts";

/** mode と source は結果に記録する。debug はテスト実行のときだけ効く */
export type RunOptions = { mode: RunMode; source: RunSource; debug?: RunDebug };

/** ワークフローのステップを上から順に実行する。投稿や HTTP、待機、LLM をどう行うかは deps で決まる */
export async function runWorkflow(
  workflow: Workflow,
  trigger: JsonObject,
  options: RunOptions,
  deps: EngineDeps,
): Promise<RunResult> {
  const startedAt = new Date();
  const outputs: JsonObject = {};
  const env = deps.env ?? {};
  const context = rootContext(trigger, outputs, env);
  const runtime: Runtime = {
    deps,
    redact: redactor(env),
    llmCalls: 0,
    callStack: [workflow.id],
    stepsRun: 0,
    called: new Map(),
    runSequence,
  };
  if (options.mode === "test" && options.debug !== undefined) {
    runtime.debug = options.debug;
    runtime.signal = options.debug.signal;
  }
  const sequence = await runSequence(workflow.steps, context, outputs, runtime);
  // 失敗を知らせる手順。steps の出力に加えて、失敗したステップと理由（伏せ字にしたもの）を引ける。
  // ここで失敗しても実行の結果は steps の失敗のまま。ステップ数の上限で止まったときも知らせられるよう数え直す
  if (sequence.error !== undefined) {
    runtime.stepsRun = 0;
  }
  const onError =
    sequence.error !== undefined && workflow.onError !== undefined && !isCancelled(runtime)
      ? await runSequence(
          workflow.onError,
          { ...context, error: { ...sequence.error } },
          outputs,
          runtime,
        )
      : undefined;

  const run: RunResult = {
    id: crypto.randomUUID(),
    workflowId: workflow.id,
    workflowName: workflow.name,
    mode: options.mode,
    source: options.source,
    status: sequence.error === undefined ? "succeeded" : "failed",
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    trigger,
    steps: sequence.results,
  };
  if (sequence.error !== undefined) {
    run.error = sequence.error;
  }
  if (sequence.stoppedBy !== undefined) {
    run.stoppedBy = sequence.stoppedBy;
  }
  if (onError !== undefined) {
    run.onError = onError.results;
  }
  return run;
}
