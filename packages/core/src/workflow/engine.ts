import { isCancelled } from "./engine/cancel.ts";
import type { EngineDeps } from "./engine/deps.ts";
import { redactor } from "./engine/redact.ts";
import type { RunOptions, RunResult } from "./engine/result.ts";
import { runResult } from "./engine/run-result.ts";
import { type Runtime, rootContext } from "./engine/runtime.ts";
import { runSequence } from "./engine/sequence.ts";
import type { JsonObject, Workflow } from "./schema.ts";

export { MAX_WORKFLOW_DEPTH } from "./engine/call.ts";
export type { RunDebug, RunEvent } from "./engine/debug.ts";
export {
  type Approvals,
  dryRunApprovals,
  dryRunSlack,
  dryRunSleep,
  type EngineDeps,
  type PostedMessage,
  type SlackMessage,
  type SlackPoster,
  type SlackUpdate,
  type Sleep,
} from "./engine/deps.ts";
export {
  type Durable,
  isResumable,
  needsDurable,
  RejectedError,
  UnknownOutcomeError,
} from "./engine/durable.ts";
export { estimateInputTokens, type LlmFailure, LlmLimitError } from "./engine/llm-failure.ts";
export type { LlmAttempt, LlmClient, LlmRequest, LlmResponse } from "./engine/llm-client.ts";
export type {
  RunCause,
  RunMode,
  RunOptions,
  RunResult,
  RunSource,
  SkipCause,
  StepResult,
  StepStatus,
} from "./engine/result.ts";
export { MAX_STEPS_PER_RUN } from "./engine/sequence.ts";

/** ワークフローのステップを上から順に実行する。投稿や HTTP、待機、LLM をどう行うかは deps で決まる */
export async function runWorkflow(
  workflow: Workflow,
  trigger: JsonObject,
  options: RunOptions,
  deps: EngineDeps,
): Promise<RunResult> {
  const startedAt = options.startedAt === undefined ? new Date() : new Date(options.startedAt);
  const outputs: JsonObject = {};
  const env = deps.env ?? {};
  const context = rootContext(trigger, outputs, env);
  const runtime: Runtime = {
    runId: options.id ?? "",
    deps,
    redact: redactor(env),
    llmCalls: 0,
    llmTokens: 0,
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
  // onError の途中で止めても、失敗の理由はステップの失敗のまま
  const cancelled = isCancelled(runtime);
  // 失敗を知らせる手順。steps の出力に加えて、失敗したステップと理由（伏せ字にしたもの）を引ける。
  // ここで失敗しても実行の結果は steps の失敗のまま。ステップ数の上限で止まったときも知らせられるよう数え直す
  if (sequence.error !== undefined) {
    runtime.stepsRun = 0;
  }
  const onError =
    sequence.error !== undefined && workflow.onError !== undefined && !cancelled
      ? await runSequence(
          workflow.onError,
          { ...context, error: { stepId: sequence.error.stepId, message: sequence.error.message } },
          outputs,
          runtime,
        )
      : undefined;

  return runResult(workflow, trigger, options, startedAt, {
    ...sequence,
    onError: onError?.results,
    cancelled,
  });
}
