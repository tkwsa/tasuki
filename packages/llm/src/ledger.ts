import type { SqlBatch, SqlStatement } from "./sql-batch.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 40;
// 一時的に届かないだけなら続けられるよう、間を空けてやり直す
const RETRY_DELAYS_MS = [200, 1000];

const CREATE = [
  "CREATE TABLE IF NOT EXISTS llm_calls (id TEXT PRIMARY KEY, day TEXT NOT NULL, expires_at INTEGER NOT NULL, open INTEGER NOT NULL, cost INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS llm_calls_by_day ON llm_calls (day, cost)",
  "CREATE INDEX IF NOT EXISTS llm_calls_open ON llm_calls (expires_at) WHERE open = 1",
];
const OPEN = "(SELECT COUNT(*) FROM llm_calls WHERE open = 1 AND expires_at > ?3)";
const SPENT = "(SELECT COALESCE(SUM(cost), 0) FROM llm_calls WHERE day = ?2)";
// 空きと予算を確かめるのと予約を 1 文で行い、同時に来ても上限を超えないようにする。上限が 0 なら確かめない
const RESERVE = `INSERT OR IGNORE INTO llm_calls (id, day, expires_at, open, cost)
  SELECT ?1, ?2, ?4, 1, ?5
  WHERE (?6 = 0 OR ${OPEN} < ?6) AND (?7 = 0 OR ${SPENT} + ?5 <= ?7)`;
const OUTCOME = `SELECT json_object('state', CASE
  WHEN EXISTS (SELECT 1 FROM llm_calls WHERE id = ?1) THEN 'reserved'
  WHEN ?4 > 0 AND ${OPEN} >= ?4 THEN 'busy'
  ELSE 'over-budget' END) AS result, ?2 AS day`;
const SETTLE =
  "UPDATE llm_calls SET open = 0, cost = CASE WHEN ?2 < 0 THEN cost ELSE ?2 END WHERE id = ?1";

export type Limits = { concurrency: number; dailyBudget: number };
export type Reservation = { id: string; cost: number; leaseMs: number };
export type Reserved = "reserved" | "busy" | "over-budget";

/** 全体で共有する、llm の呼び出しの記録。どちらも、確かめられなければ投げる */
export type Ledger = {
  /** 枠と予算を取る。同じ id なら何度呼んでも 1 件のまま */
  reserve: (reservation: Reservation) => Promise<Reserved>;
  /** 枠を返し、推定額を実際の量に直す。undefined なら予約した額のまま。自分の id の枠だけを返す */
  settle: (id: string, cost: number | undefined) => Promise<void>;
};

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function sqlLedger(batch: SqlBatch, limits: Limits, now: () => number = Date.now): Ledger {
  let ready: Promise<unknown> | undefined;
  let preparedDay = "";
  function prepare(): Promise<unknown> {
    const old = utcDay(now() - KEEP_DAYS * DAY_MS);
    const create = CREATE.map(function (sql): SqlStatement {
      return { sql, values: [] };
    });
    return batch([...create, { sql: "DELETE FROM llm_calls WHERE day < ?", values: [old] }]);
  }
  async function send(statements: SqlStatement[]) {
    for (const delay of [...RETRY_DELAYS_MS, null]) {
      try {
        // 動き続けるプロセスでも古い記録が消えるよう、日付が変わったらもう一度行う
        const today = utcDay(now());
        if (ready === undefined || preparedDay !== today) {
          preparedDay = today;
          ready = prepare();
        }
        await ready;
        return await batch(statements);
      } catch (error) {
        ready = undefined;
        if (delay === null) {
          throw error;
        }
        await new Promise(function (resolve) {
          setTimeout(resolve, delay);
        });
      }
    }
    return [];
  }
  return {
    async reserve({ id, cost, leaseMs }) {
      const time = now();
      const day = utcDay(time);
      const { concurrency, dailyBudget } = limits;
      const results = await send([
        { sql: RESERVE, values: [id, day, time, time + leaseMs, cost, concurrency, dailyBudget] },
        { sql: OUTCOME, values: [id, day, time, concurrency] },
      ]);
      return (JSON.parse(String(results[1]?.[0]?.result)) as { state: Reserved }).state;
    },
    async settle(id, cost) {
      await send([{ sql: SETTLE, values: [id, cost ?? -1] }]);
    },
  };
}
