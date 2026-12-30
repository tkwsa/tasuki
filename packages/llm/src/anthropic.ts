import Anthropic from "@anthropic-ai/sdk";
import type {
  LlmAttempt,
  LlmClient,
  LlmRequest,
  LlmResponse,
} from "@tasuki/core/workflow/engine.ts";
import { toApiError } from "./llm-error.ts";

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

function params(request: LlmRequest) {
  return {
    model: request.model,
    max_tokens: request.maxTokens,
    ...(request.system === undefined ? {} : { system: request.system }),
    ...(request.effort === undefined ? {} : { output_config: { effort: request.effort } }),
    messages: [{ role: "user" as const, content: request.prompt }],
    betas: [FALLBACK_BETA],
    fallbacks: "default" as const,
  };
}

/** 断ったモデルの分も課金されることがあるので、内訳があれば全部数える（課金されない分も入り、多めになる） */
function attemptsOf({ model, usage }: Anthropic.Beta.BetaMessage): LlmAttempt[] {
  return (usage.iterations ?? [usage]).map(function (used) {
    return {
      model: ("model" in used ? used.model : null) ?? model,
      inputTokens:
        used.input_tokens +
        (used.cache_creation_input_tokens ?? 0) +
        (used.cache_read_input_tokens ?? 0),
      outputTokens: used.output_tokens,
    };
  });
}

function toResponse(message: Anthropic.Beta.BetaMessage): LlmResponse {
  const text = message.content
    .flatMap(function (block) {
      return block.type === "text" ? [block.text] : [];
    })
    .join("");
  return {
    text,
    model: message.model,
    stopReason: message.stop_reason,
    usage: {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
    },
    attempts: attemptsOf(message),
  };
}

/**
 * Claude API（Messages API）で llm ステップを動かす。
 * 認証情報は SDK が環境から探す（ANTHROPIC_API_KEY か `ant auth login` のプロファイル）。
 * 安全上の理由で断られたときは、サーバー側の既定のフォールバック先で続けさせる。
 */
export function createAnthropicLlm(client: Anthropic = new Anthropic()): LlmClient {
  return {
    async complete(request, onText, signal) {
      const options = {
        timeout: request.timeoutMs,
        maxRetries: request.maxRetries,
        ...(signal === undefined ? {} : { signal }),
      };
      try {
        if (onText === undefined) {
          return toResponse(await client.beta.messages.create(params(request), options));
        }
        const stream = client.beta.messages.stream(params(request), options);
        stream.on("text", function forward(delta) {
          onText(delta);
        });
        return toResponse(await stream.finalMessage());
      } catch (error) {
        throw toApiError(error);
      }
    },
  };
}
