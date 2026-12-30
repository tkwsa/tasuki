import { evaluate } from "../condition.ts";
import type { JsonObject, Step } from "../schema.ts";
import { describeFailure, throwIfCancelled } from "./cancel.ts";
import { emit, markUntil, pinnedResult, skipCause } from "./debug.ts";
import { executeDurably } from "./durable-step.ts";
import { describeSkip, type Sequence, type SkipCause, type StepResult } from "./result.ts";
import { type Runtime, StepError } from "./runtime.ts";
import { type Executed, executeStep } from "./sequence-step.ts";
import { failedResult } from "./step-result.ts";

/**
 * 1 回の実行で動かせるステップの数（loop の中と呼んだ先も数え、飛ばしたものは数えない）。
 * loop の中で workflow を呼ぶと回数が掛け算で増えるので、実行全体で止める。onError は steps とは別に数える
 */
export const MAX_STEPS_PER_RUN = 1000;

/** if を確かめ、固定した出力があればそれを使い、無ければ動かす。飛ばすなら null */
async function attempt(
  step: Step,
  context: JsonObject,
  outputs: JsonObject,
  runtime: Runtime,
): Promise<Executed | null> {
  throwIfCancelled(runtime);
  if (step.if !== undefined && !evaluate(step.if, context)) {
    return null;
  }
  const pinned = pinnedResult(runtime, step);
  if (pinned !== null) {
    return pinned;
  }
  runtime.stepsRun += 1;
  if (runtime.stepsRun > MAX_STEPS_PER_RUN) {
    throw new StepError(`1 回の実行で動かせるステップは ${MAX_STEPS_PER_RUN} 個まで`, {});
  }
  emit(runtime, { type: "step-start", id: step.id, stepType: step.type });
  const { durable } = runtime.deps;
  return durable === undefined
    ? executeStep(step, context, outputs, runtime, performance.now())
    : executeDurably(durable, step, context, outputs, runtime);
}

/**
 * ステップを上から順に実行する。失敗したら残りは skipped にして終える。
 * filter が偽になったら、残りは skipped にして（失敗ではなく）終える。
 * 各ステップの生の出力は outputs に書き足し、後続のステップから引けるようにする。
 */
export async function runSequence(
  steps: Step[],
  context: JsonObject,
  outputs: JsonObject,
  runtime: Runtime,
): Promise<Sequence> {
  const sequence: Sequence = { results: [] };
  function record(result: StepResult): void {
    sequence.results.push(result);
    if (result.status === "failed") {
      const { id: stepId, error: message = "", failure } = result;
      sequence.error = { stepId, message, ...(failure === undefined ? {} : { failure }) };
    }
    emit(runtime, { type: "step-end", id: result.id, status: result.status });
  }
  function skip(step: Step, cause: SkipCause): void {
    const { id, type } = step;
    record({
      id,
      type,
      status: "skipped",
      reason: describeSkip(cause),
      skip: cause,
      durationMs: 0,
    });
  }

  for (const step of steps) {
    const cause = skipCause(sequence, runtime);
    if (cause !== null) {
      skip(step, cause);
      continue;
    }
    const begin = performance.now();
    try {
      const executed = await attempt(step, context, outputs, runtime);
      if (executed === null) {
        skip(step, { kind: "condition-false" });
      } else {
        if (executed.output !== undefined) {
          outputs[step.id] = executed.output;
        }
        record(executed.result);
        if (executed.stop === true) {
          sequence.stoppedBy = step.id;
        }
      }
    } catch (caught) {
      record(failedResult(step, describeFailure(caught, runtime), begin, runtime.redact));
    }
    markUntil(step, runtime);
  }
  return sequence;
}
