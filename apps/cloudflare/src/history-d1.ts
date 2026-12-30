import type { RunResult, StepResult } from "@tasuki/core/workflow/engine.ts";
import { LIST_LIMIT, parseRow, type RunHistory } from "@tasuki/core/workflow/history.ts";
import type { D1 } from "./platform.ts";

// これより古い実行は消す（SQLite 版と同じ）
const KEEP = 1000;
// D1 の 1 行の上限は 2 MB。ほかの列の分を空けておく
const MAX_RESULT_BYTES = 1_900_000;

const CREATE = [
  "CREATE TABLE IF NOT EXISTS runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, workflow_id TEXT NOT NULL, result TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS runs_by_workflow ON runs (workflow_id, seq)",
];

function withoutData(steps: StepResult[]): StepResult[] {
  return steps.map(function ({ input: _i, output: _o, iterations: _it, calls: _c, ...rest }) {
    return rest;
  });
}

/** 1 行に収まらないほど大きい実行は、入力と出力を落として成功・失敗と理由だけ残す */
function serialize(run: RunResult): string {
  const json = JSON.stringify(run);
  if (new TextEncoder().encode(json).length <= MAX_RESULT_BYTES) {
    return json;
  }
  console.warn(`[run] ${run.workflowId} の結果が大きいので、入力と出力を落として残す`);
  const slim: RunResult = { ...run, trigger: {}, steps: withoutData(run.steps) };
  if (run.onError !== undefined) {
    slim.onError = withoutData(run.onError);
  }
  return JSON.stringify(slim);
}

// テーブルを作り終えた DB（Worker が起動している間に 1 回で済ませる）
const ready = new WeakSet<D1>();

export type D1RunHistory = RunHistory & {
  /** 同じ id がもうあれば何もしない */
  addIfMissing: (run: RunResult) => Promise<void>;
};

/** 実行結果を D1 に残す。テーブルは最初に使うときに作る */
export function d1History(db: D1): D1RunHistory {
  async function prepare(sql: string) {
    if (!ready.has(db)) {
      await db.batch(
        CREATE.map(function (statement) {
          return db.prepare(statement);
        }),
      );
      ready.add(db);
    }
    return db.prepare(sql);
  }
  async function select(sql: string, ...values: (string | number)[]): Promise<RunResult[]> {
    const { results } = await (await prepare(sql)).bind(...values).all();
    return results.flatMap(function (row) {
      const run = parseRow(row.result);
      return run === undefined ? [] : [run];
    });
  }
  async function insert(onConflict: "REPLACE" | "IGNORE", run: RunResult): Promise<void> {
    const add = await prepare(
      `INSERT OR ${onConflict} INTO runs (id, workflow_id, result) VALUES (?, ?, ?)`,
    );
    const trim = await prepare("DELETE FROM runs WHERE seq <= (SELECT MAX(seq) FROM runs) - ?");
    await db.batch([add.bind(run.id, run.workflowId, serialize(run)), trim.bind(KEEP)]);
  }
  return {
    add(run) {
      return insert("REPLACE", run);
    },
    addIfMissing(run) {
      return insert("IGNORE", run);
    },
    async list(workflowId) {
      return workflowId === undefined
        ? select("SELECT result FROM runs ORDER BY seq DESC LIMIT ?", LIST_LIMIT)
        : select(
            "SELECT result FROM runs WHERE workflow_id = ? ORDER BY seq DESC LIMIT ?",
            workflowId,
            LIST_LIMIT,
          );
    },
    async get(runId) {
      return (await select("SELECT result FROM runs WHERE id = ?", runId))[0];
    },
  };
}
