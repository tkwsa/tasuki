import type { LlmClient } from "@tasuki/core/workflow/engine.ts";

const DEFAULT_LLM_MAX_CONCURRENCY = 4;

/**
 * 同時に走る呼び出しを max 件までにする。超えた分は来た順に待たせる。
 * 実行をまたいで効くよう、プロセスで 1 つだけ作って全ワークフローで共有する。
 */
export function limitConcurrency(
  client: LlmClient,
  max: number = DEFAULT_LLM_MAX_CONCURRENCY,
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
        signal?.removeEventListener("abort", leave);
        resolve();
      }
      // 止められたら列から抜ける（残すと、使わない呼び出しに枠が渡る）
      function leave(): void {
        waiting.splice(waiting.indexOf(enter), 1);
        reject(signal?.reason as Error);
      }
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
