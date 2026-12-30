import Anthropic from "@anthropic-ai/sdk";
import type { LlmClient, LlmRequest, LlmResponse } from "@tasuki/core/workflow/engine.ts";
import { LlmApiError } from "./llm-error.ts";

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

function describeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "Claude API の認証に失敗した（ant auth login か ANTHROPIC_API_KEY を確かめる）";
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return "Claude API が時間内に返らなかった";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Claude API のレート制限に当たった";
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude API ${error.status}: ${error.message}`;
  }
  return (error as Error).message;
}

/** 受け付けられずに 4xx で返った。408 と 409 は、処理が始まっていたか分からない */
function wasRejected(error: unknown): boolean {
  const status = error instanceof Anthropic.APIError ? (error.status ?? 0) : 0;
  return status >= 400 && status < 500 && status !== 408 && status !== 409;
}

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
        throw new LlmApiError(describeError(error), wasRejected(error));
      }
    },
  };
}
