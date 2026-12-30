import { type LlmClient, LlmLimitError } from "@tasuki/core/workflow/engine.ts";

const DEFAULT_LLM_MAX_CONCURRENCY = 4;

/**
 * 同時に走る呼び出しを max 件までにする。超えた分は来た順に待たせ、maxWaitMs を過ぎたら失敗にする。
 * 実行をまたいで効くよう、プロセスで 1 つだけ作って全ワークフローで共有する。
 */
export function limitConcurrency(
  client: LlmClient,
  max: number = DEFAULT_LLM_MAX_CONCURRENCY,
  maxWaitMs?: number,
): LlmClient {
  // 0 以下だと誰も枠を取れず、全部の呼び出しが永久に待つ
  if (!Number.isInteger(max) || max < 1) {
    throw new Error(`同時実行数は 1 以上の整数にする（${max}）`);
  }
  let running = 0;
  const waiting: (() => void)[] = [];
  async function acquire(signal: AbortSignal | undefined): Promise<void> {
    signal?.throwIfAborted();
    if (running < max) {
      running += 1;
      return;
    }
    await new Promise<void>(function (resolve, reject) {
      function enter(): void {
        clearTimeout(timer);
        signal?.removeEventListener("abort", leave);
        resolve();
      }
      // 止められたら列から抜ける（残すと、使わない呼び出しに枠が渡る）
      function leave(): void {
        clearTimeout(timer);
        waiting.splice(waiting.indexOf(enter), 1);
        reject(signal?.reason as Error);
      }
      function giveUp(): void {
        signal?.removeEventListener("abort", leave);
        waiting.splice(waiting.indexOf(enter), 1);
        const message = `llm の枠（LLM_MAX_CONCURRENCY）が ${(maxWaitMs ?? 0) / 1000} 秒以内に空かなかった`;
        reject(new LlmLimitError("llm-wait", message));
      }
      const timer = maxWaitMs === undefined ? undefined : setTimeout(giveUp, maxWaitMs);
      waiting.push(enter);
      signal?.addEventListener("abort", leave, { once: true });
    });
  }
  // 待っている呼び出しがあれば、枠を返さずにそのまま渡す
  function release(): void {
    const next = waiting.shift();
    if (next === undefined) {
      running -= 1;
    } else {
      next();
    }
  }
  return {
    async complete(request, onText, signal) {
      await acquire(signal);
      try {
        return await client.complete(request, onText, signal);
      } finally {
        release();
      }
    },
  };
}
