import { logEvent } from "@tasuki/core/log.ts";
import {
  estimateInputTokens,
  type LlmClient,
  LlmLimitError,
  type LlmRequest,
  type LlmResponse,
} from "@tasuki/core/workflow/engine.ts";
import { acquire } from "./acquire.ts";
import type { Ledger } from "./ledger.ts";
import { LlmApiError } from "./llm-error.ts";
import { microDollars, type Prices } from "./prices.ts";

// 1 回の試行の時間切れに足す、再試行の前の待ちなどの分
const ATTEMPT_MARGIN_MS = 60_000;
// 呼び出しを打ち切ってから、枠の期限が切れるまでの余裕
const LEASE_MARGIN_MS = 30_000;

export type SharedLimit = {
  ledger: Ledger;
  /** 1 日の推定予算を使うときだけ渡す */
  prices?: Prices;
  maxWaitMs: number;
};

/** 全体で共有する枠と予算を取ってから呼ぶ。終わったら枠を返し、使った量で精算する */
export function limitShared(client: LlmClient, shared: SharedLimit): LlmClient {
  const { ledger, prices } = shared;

  function estimate(request: LlmRequest, attempts: number): number {
    if (prices === undefined) {
      return 0;
    }
    const cost = microDollars(
      prices,
      request.model,
      estimateInputTokens(request),
      request.maxTokens,
    );
    if (cost === undefined) {
      throw new LlmLimitError(
        "llm-budget",
        `${request.model} の価格が分からず、1 日の推定予算を確かめられない（LLM_PRICES に足す）`,
      );
    }
    return cost * attempts;
  }

  function actualCost(response: LlmResponse): number | undefined {
    const { inputTokens, outputTokens } = response.usage;
    return prices && microDollars(prices, response.model, inputTokens, outputTokens);
  }

  /** 返せなくても、枠は期限で空き、額は多めのまま残る。呼び出しの結果は変えない */
  async function settle(id: string, cost: number | undefined): Promise<void> {
    await ledger.settle(id, cost).catch(function (error: unknown) {
      logEvent("warn", "llm.settle_failed", { error: (error as Error).message });
    });
  }

  return {
    async complete(request, onText, signal) {
      const attempts = request.maxRetries + 1;
      const id = crypto.randomUUID();
      const maxMs = (request.timeoutMs + ATTEMPT_MARGIN_MS) * attempts;
      // 失敗して費用が分からなければ、予約した額のまま数える
      let cost: number | undefined = 0;
      const reservation = {
        id,
        cost: estimate(request, attempts),
        leaseMs: maxMs + LEASE_MARGIN_MS,
      };
      try {
        await acquire(shared, reservation, signal);
        signal?.throwIfAborted();
        // 枠の期限が切れたあとまで動き続けないようにする
        const limit = AbortSignal.timeout(maxMs);
        const stop = signal === undefined ? limit : AbortSignal.any([signal, limit]);
        cost = undefined;
        const response = await client.complete(request, onText, stop);
        cost = actualCost(response);
        return response;
      } catch (error) {
        cost = error instanceof LlmApiError && error.free ? 0 : cost;
        throw error;
      } finally {
        await settle(id, cost);
      }
    },
  };
}
