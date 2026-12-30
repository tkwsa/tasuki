import type { JsonObject, JsonValue, Step } from "../schema.ts";
import { isObject } from "../template.ts";
import type { EngineDeps, SlackPoster } from "./deps.ts";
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

/** 外へ送り始めたかを覚える、エンジンの依存 */
function watch(deps: EngineDeps) {
  const state = { sent: false };
  const { fetch: send, slack } = deps;
  async function watchedFetch(...args: Parameters<typeof fetch>): Promise<Response> {
    // 読めない URL は、送る前に fetch が投げる
    state.sent ||= URL.canParse(String(args[0]));
    return send(...args);
  }
  const watchedSlack: SlackPoster | null = slack && {
    postMessage(message) {
      state.sent = true;
      return slack.postMessage(message);
    },
  };
  return { state, deps: { ...deps, fetch: watchedFetch as typeof fetch, slack: watchedSlack } };
}

/** 書き込みを送ったのに、相手側で済んだかどうか分からない失敗か */
function isUncertain(step: Step, caught: unknown): boolean {
  if (step.type !== "http" || step.method === "GET") {
    return step.type === "slack.post" && !(caught instanceof RejectedError);
  }
  // 応答を読み終えていれば output がある。5xx は、途中まで処理したあとや中継の時間切れでも返る
  const output = caught instanceof StepError ? caught.output : undefined;
  return !(isObject(output) && typeof output.status === "number" && output.status < 500);
}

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
  try {
    const { result, output } = await executeStep(step, context, outputs, inner, begin);
    if (output === undefined || JSON.stringify(output) !== JSON.stringify(result.output)) {
      return { result, ...(output === undefined ? {} : { output }), llmCalls: inner.llmCalls };
    }
    const { output: _same, ...rest } = result;
    return { result: rest, output, llmCalls: inner.llmCalls };
  } catch (caught) {
    const result = failedResult(step, caught, begin, runtime.redact);
    if (watched.state.sent && isUncertain(step, caught)) {
      result.unknown = true;
      result.error = `相手側で済んだか分からない: ${result.error ?? ""}`;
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
