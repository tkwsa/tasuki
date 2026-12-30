import { logEvent } from "@tasuki/core/log.ts";
import {
  estimateInputTokens,
  LlmLimitError,
  type LlmRequest,
  type LlmResponse,
} from "@tasuki/core/workflow/engine.ts";
import { microDollars, type Prices } from "./prices.ts";

// どちらも 100 万分の 1 ドル。prices が無ければ予算を使わないので 0

/** 呼ぶ前に取っておく、多めの額。再試行もすべて使う前提にする */
export function reservedCost(prices: Prices | undefined, request: LlmRequest): number {
  if (prices === undefined) {
    return 0;
  }
  const { model, maxTokens, maxRetries } = request;
  const cost = microDollars(prices, model, estimateInputTokens(request), maxTokens);
  if (cost === undefined) {
    throw new LlmLimitError(
      "llm-budget",
      `${model} の価格が分からず、1 日の推定予算を確かめられない（LLM_PRICES に足す）`,
    );
  }
  return cost * (maxRetries + 1);
}

/** 使った量での額。価格の分からないモデルが混じっていれば undefined（予約した額のまま数える） */
export function actualCost(
  prices: Prices | undefined,
  { model, usage, attempts }: LlmResponse,
): number | undefined {
  if (prices === undefined) {
    return 0;
  }
  let total = 0;
  for (const used of attempts ?? [{ model, ...usage }]) {
    const cost = microDollars(prices, used.model, used.inputTokens, used.outputTokens);
    if (cost === undefined) {
      logEvent("warn", "llm.price_unknown", { model: used.model });
      return undefined;
    }
    total += cost;
  }
  return total;
}
