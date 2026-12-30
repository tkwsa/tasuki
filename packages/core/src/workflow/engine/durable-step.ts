import type { JsonObject, JsonValue, Step } from "../schema.ts";
import { type Durable, isSaved } from "./durable.ts";
import type { StepResult } from "./result.ts";
import type { Runtime } from "./runtime.ts";
import { isUncertain, watch } from "./sent.ts";
import { type Executed, executeStep } from "./sequence-step.ts";
import { failedResult } from "./step-result.ts";

/**
 * 残しておく 1 ステップ分。output は後続に渡す生の値で、伏せ字にしていない。
 * 伏せ字にしても変わらなければ result.output を省き、大きい値を二重に残さない
 */
type Saved = { result: StepResult; output?: JsonValue; llmCalls: number; llmTokens?: number };

/** 動かして、成功も失敗も残せる値にする（投げるのは、残す仕組みの側で切れたときだけにする） */
async function run(
  step: Step,
  context: JsonObject,
  outputs: JsonObject,
  runtime: Runtime,
): Promise<Saved> {
  const begin = performance.now();
  const watched = watch(runtime.deps);
  const inner: Runtime = { ...runtime, deps: watched.deps };
  function used() {
    return { llmCalls: inner.llmCalls, llmTokens: inner.llmTokens };
  }
  try {
    const { result, output } = await executeStep(step, context, outputs, inner, begin);
    if (output === undefined || JSON.stringify(output) !== JSON.stringify(result.output)) {
      return { result, ...(output === undefined ? {} : { output }), ...used() };
    }
    const { output: _same, ...rest } = result;
    return { result: rest, output, ...used() };
  } catch (caught) {
    const result = failedResult(step, caught, begin, runtime.redact);
    if (watched.state.sent && isUncertain(step, caught)) {
      result.unknown = true;
      result.error = `相手側で済んだか分からない: ${result.error ?? ""}`;
    }
    return { result, ...used() };
  }
}

/** 途中で切れても続きから動かせるように、ステップを 1 つ動かす */
export async function executeDurably(
  durable: Durable,
  step: Step,
  context: JsonObject,
  outputs: JsonObject,
  runtime: Runtime,
): Promise<Executed> {
  if (step.type === "wait") {
    const ms = step.seconds * 1000;
    await durable.sleep(step.id, ms);
    const output: JsonObject = { waitedSeconds: step.seconds };
    const input: JsonObject = { seconds: step.seconds };
    const { id, type } = step;
    return { result: { id, type, status: "succeeded", input, output, durationMs: ms }, output };
  }
  if (!isSaved(step)) {
    return executeStep(step, context, outputs, runtime, performance.now());
  }
  const { result, output, llmCalls, llmTokens } = await durable.once(step.id, function work() {
    return run(step, context, outputs, runtime);
  });
  // 残した結果で通り過ぎたときも、llm を呼んだ回数の上限を数え続ける
  runtime.llmCalls = llmCalls;
  // この項目ができる前に残した結果には無い
  runtime.llmTokens = llmTokens ?? runtime.llmTokens;
  if (output === undefined) {
    return { result };
  }
  return { result: { ...result, output: result.output ?? output }, output };
}
