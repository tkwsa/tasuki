import { LlmLimitError } from "@tasuki/core/workflow/engine.ts";
import type { Ledger, Reservation } from "./ledger.ts";
import { pause } from "./wait.ts";

const FIRST_POLL_MS = 1000;
const MAX_POLL_MS = 10_000;

/** 空くまで間を空けて確かめる。空いた順に取るので、先に待ち始めたものが先とは限らない */
export async function acquire(
  { ledger, maxWaitMs }: { ledger: Ledger; maxWaitMs: number },
  reservation: Reservation,
  signal?: AbortSignal,
): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (let delay = FIRST_POLL_MS; ; delay = Math.min(delay * 2, MAX_POLL_MS)) {
    signal?.throwIfAborted();
    const state = await ledger.reserve(reservation).catch(function (error: unknown): never {
      const reason = (error as Error).message;
      const message = `llm の共有の上限を確かめられないので、呼ばなかった: ${reason}`;
      throw new LlmLimitError("llm-limit-unavailable", message);
    });
    if (state === "reserved") {
      return;
    }
    if (state === "over-budget") {
      const message = "llm の 1 日の推定予算（LLM_DAILY_BUDGET_USD）を超えるので、呼ばなかった";
      throw new LlmLimitError("llm-budget", message);
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      const message = `llm の共有の枠（LLM_SHARED_CONCURRENCY）が ${maxWaitMs / 1000} 秒以内に空かなかった`;
      throw new LlmLimitError("llm-wait", message);
    }
    await pause(Math.min(delay, left), signal);
  }
}
