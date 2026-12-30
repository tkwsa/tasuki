import { positiveIntEnv } from "@tasuki/core/env.ts";
import type { LlmClient } from "@tasuki/core/workflow/engine.ts";
import { sqlLedger } from "./ledger.ts";
import { limitConcurrency } from "./limit.ts";
import { pricesFrom } from "./prices.ts";
import { limitShared } from "./shared-limit.ts";
import type { SqlBatch } from "./sql-batch.ts";

const DEFAULT_MAX_WAIT_SECONDS = 300;
// これより長いと setTimeout が扱えない長さに近づき、待たずに終わってしまう
const LONGEST_WAIT_SECONDS = 24 * 60 * 60;

function maxWait(): number {
  const seconds = positiveIntEnv("LLM_MAX_WAIT_SECONDS") ?? DEFAULT_MAX_WAIT_SECONDS;
  if (seconds > LONGEST_WAIT_SECONDS) {
    throw new Error(`LLM_MAX_WAIT_SECONDS は ${LONGEST_WAIT_SECONDS} までにする（${seconds}）`);
  }
  return seconds * 1000;
}

/** 未設定なら 0（上限なし）。100 万分の 1 ドルにする */
function dailyBudget(raw: string | undefined): number {
  if (raw === undefined || raw === "") {
    return 0;
  }
  const micro = Math.round(Number(raw) * 1_000_000);
  if (!Number.isSafeInteger(micro) || micro <= 0) {
    throw new Error(`LLM_DAILY_BUDGET_USD は正の数にする（${raw}）`);
  }
  return micro;
}

/**
 * 環境変数の上限を付けて llm を呼べるようにする。batch は共有の記録の置き場所で、
 * 無いのに共有の上限が書いてあれば起動を止める（効いていない上限を、効いていると思わせない）
 */
export function limitFromEnv(client: LlmClient, batch: SqlBatch | null): LlmClient {
  const maxWaitMs = maxWait();
  const max = positiveIntEnv("LLM_MAX_CONCURRENCY");
  const concurrency = positiveIntEnv("LLM_SHARED_CONCURRENCY") ?? 0;
  const budget = dailyBudget(process.env.LLM_DAILY_BUDGET_USD);
  const prices = pricesFrom(process.env.LLM_PRICES);
  if (concurrency === 0 && budget === 0) {
    return limitConcurrency(client, max, maxWaitMs);
  }
  if (batch === null) {
    throw new Error(
      "LLM_SHARED_CONCURRENCY と LLM_DAILY_BUDGET_USD は、RUNS_DB が Firestore のときは使えない",
    );
  }
  const ledger = sqlLedger(batch, { concurrency, dailyBudget: budget });
  const shared = { ledger, maxWaitMs, ...(budget === 0 ? {} : { prices }) };
  return limitConcurrency(limitShared(client, shared), max, maxWaitMs);
}
