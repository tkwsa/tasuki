import type { JsonObject, JsonValue, Step } from "../schema.ts";
import { type Durable, isSaved, RejectedError } from "./durable.ts";
import type { StepResult } from "./result.ts";
import { type Runtime, StepError } from "./runtime.ts";
import { type Executed, executeStep } from "./sequence-step.ts";
import { failedResult } from "./step-result.ts";

/**
 * 残しておく 1 ステップ分。output は後続に渡す生の値で、伏せ字にしていない。
 * 伏せ字にしても変わらなければ result.output を省き、大きい値を二重に残さない
 */
type Saved = { result: StepResult; output?: JsonValue; llmCalls: number };

/** 応答を待っているあいだだけ waiting が true になる fetch */
function watchFetch(send: typeof fetch) {
  const state = { waiting: false };
  async function watched(...args: Parameters<typeof fetch>): Promise<Response> {
    state.waiting = true;
    const response = await send(...args);
    state.waiting = false;
    return response;
  }
  return { state, fetch: watched as typeof fetch };
}

/** 書き込みを送ったのに、相手から成否が返っていない失敗か */
function isUncertain(step: Step, caught: unknown, waiting: boolean): boolean {
  if (step.type === "http") {
    return step.method !== "GET" && waiting;
  }
  const known = caught instanceof StepError || caught instanceof RejectedError;
  return step.type === "slack.post" && !known;
}

/** 動かして、成功も失敗も残せる値にする（投げるのは、残す仕組みの側で切れたときだけにする） */
async function run(
  step: Step,
  context: JsonObject,
  outputs: JsonObject,
  runtime: Runtime,
): Promise<Saved> {
  const begin = performance.now();
  const watched = watchFetch(runtime.deps.fetch);
  const inner: Runtime = { ...runtime, deps: { ...runtime.deps, fetch: watched.fetch } };
  try {
    const { result, output } = await executeStep(step, context, outputs, inner, begin);
    if (output === undefined || JSON.stringify(output) !== JSON.stringify(result.output)) {
      return { result, ...(output === undefined ? {} : { output }), llmCalls: inner.llmCalls };
    }
    const { output: _same, ...rest } = result;
    return { result: rest, output, llmCalls: inner.llmCalls };
  } catch (caught) {
    const result = failedResult(step, caught, begin, runtime.redact);
    if (isUncertain(step, caught, watched.state.waiting)) {
      result.unknown = true;
      result.error = `相手に届いたか分からない: ${result.error ?? ""}`;
    }
    return { result, llmCalls: inner.llmCalls };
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
  const { result, output, llmCalls } = await durable.once(step.id, function work() {
    return run(step, context, outputs, runtime);
  });
  // 残した結果で通り過ぎたときも、llm を呼んだ回数の上限を数え続ける
  runtime.llmCalls = llmCalls;
  if (output === undefined) {
    return { result };
  }
  return { result: { ...result, output: result.output ?? output }, output };
}
