import type { JsonObject, LeafStep } from "../schema.ts";
import { render } from "../template.ts";
import type { LlmRequest, LlmResponse } from "./llm-client.ts";
import { estimateInputTokens, LlmLimitError } from "./llm-failure.ts";
import { type Runtime, StepError, type StepOutcome } from "./runtime.ts";

const DEFAULT_LLM_MAX_CALLS_PER_RUN = 20;

// 途中で切れた返答を後続のステップ（Slack への投稿など）に流さない
const PROBLEMS: Record<string, string> = {
  refusal: "LLM が応答を断った（stop_reason: refusal）",
  max_tokens: "LLM の返答が maxTokens で切れた（maxTokens を増やす）",
  model_context_window_exceeded: "LLM の返答が文脈長の上限で切れた（prompt を短くする）",
};

type LlmStep = Extract<LeafStep, { type: "llm" }>;

export async function runLlm(
  step: LlmStep,
  context: JsonObject,
  runtime: Runtime,
): Promise<StepOutcome> {
  const { deps } = runtime;
  const request: LlmRequest = {
    model: step.model,
    prompt: render(step.prompt, context),
    maxTokens: step.maxTokens,
    timeoutMs: step.timeoutSeconds * 1000,
    maxRetries: step.maxRetries,
  };
  if (step.system !== undefined) {
    request.system = render(step.system, context);
  }
  if (step.effort !== undefined) {
    request.effort = step.effort;
  }
  const input: JsonObject = { ...request };
  const maxCalls = deps.llmMaxCallsPerRun ?? DEFAULT_LLM_MAX_CALLS_PER_RUN;
  if (runtime.llmCalls >= maxCalls) {
    throw new StepError(
      `llm を呼べるのは 1 回の実行で ${maxCalls} 回まで`,
      input,
      undefined,
      "llm-calls",
    );
  }
  const estimate = estimateInputTokens(request) + request.maxTokens;
  const maxTokens = deps.llmMaxTokensPerRun;
  if (maxTokens !== undefined && runtime.llmTokens + estimate > maxTokens) {
    const used = `ここまで ${runtime.llmTokens}、この呼び出しの見積もり ${estimate}`;
    const message = `llm で使えるのは 1 回の実行で ${maxTokens} トークンまで（${used}）`;
    throw new StepError(message, input, undefined, "llm-tokens");
  }
  // 失敗した呼び出しも課金されうるので、呼ぶ前に数える。模擬の実行でも数え、本番で上限に当たることに気づけるようにする
  runtime.llmCalls += 1;
  if (deps.simulate) {
    const usage = { inputTokens: 0, outputTokens: 0 };
    const text = `[simulated] ${step.model}`;
    return {
      input,
      output: { text, model: step.model, stopReason: "end_turn", usage, dryRun: true },
    };
  }
  if (deps.llm === undefined) {
    throw new StepError("LLM が未設定", input);
  }
  // 失敗した呼び出しは使った量が分からないので、見積もりのまま数える
  const before = runtime.llmTokens;
  runtime.llmTokens += estimate;
  let response: LlmResponse;
  try {
    const onEvent = runtime.debug?.onEvent;
    response = await deps.llm.complete(
      request,
      onEvent === undefined
        ? undefined
        : function onText(text) {
            onEvent({ type: "llm-text", id: step.id, text });
          },
      runtime.signal,
    );
  } catch (caught) {
    const limited = caught instanceof LlmLimitError;
    if (limited) {
      runtime.llmTokens = before;
    }
    const failure = limited ? caught.failure : "llm-api";
    throw new StepError((caught as Error).message, input, undefined, failure);
  }
  const { attempts, ...answer } = response;
  runtime.llmTokens = (attempts ?? [answer.usage]).reduce(function (sum, used) {
    return sum + used.inputTokens + used.outputTokens;
  }, before);
  const output: JsonObject = { ...answer, usage: { ...answer.usage } };
  const problem = PROBLEMS[response.stopReason ?? ""];
  if (problem !== undefined) {
    throw new StepError(problem, input, output, "llm-api");
  }
  return { input, output };
}
