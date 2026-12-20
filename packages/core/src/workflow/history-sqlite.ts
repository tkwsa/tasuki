import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RunResult } from "./engine.ts";
import { LIST_LIMIT, type RunHistory } from "./history.ts";

// これより古い実行は消す（ファイルが際限なく大きくならないように）
const KEEP = 1000;
// ほかのプロセスが書いている間に待つ時間（1 プロセス版と Worker が同じファイルに書くときなど）
const BUSY_TIMEOUT_MS = 5000;

/** 残した行を読む。壊れた行は読み飛ばす（1 件のせいで一覧が全部出なくならないように） */
function parseRow(value: unknown): RunResult | undefined {
  try {
    return JSON.parse(String(value)) as RunResult;
  } catch {
    return undefined;
  }
}

/** 実行結果を SQLite のファイルに残す。再起動しても消えない。path が ":memory:" ならメモリの中 */
export class SqliteRunHistory implements RunHistory {
  readonly #db: DatabaseSync;
  readonly #keep: number;

  constructor(path: string, keep = KEEP) {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.#db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS });
    this.#keep = keep;
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS runs (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        workflow_id TEXT NOT NULL,
        result TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS runs_by_workflow ON runs (workflow_id, seq);
    `);
  }

  async add(run: RunResult): Promise<void> {
    // 足すのと古いものを消すのを 1 つにまとめる（ほかのプロセスの追加と混ざって件数がずれないように）
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#db
        .prepare("INSERT OR REPLACE INTO runs (id, workflow_id, result) VALUES (?, ?, ?)")
        .run(run.id, run.workflowId, JSON.stringify(run));
      this.#db
        .prepare("DELETE FROM runs WHERE seq <= (SELECT MAX(seq) FROM runs) - ?")
        .run(this.#keep);
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  async list(workflowId?: string): Promise<RunResult[]> {
    const rows =
      workflowId === undefined
        ? this.#db.prepare("SELECT result FROM runs ORDER BY seq DESC LIMIT ?").all(LIST_LIMIT)
        : this.#db
            .prepare("SELECT result FROM runs WHERE workflow_id = ? ORDER BY seq DESC LIMIT ?")
            .all(workflowId, LIST_LIMIT);
    return rows.flatMap(function (row) {
      const run = parseRow(row.result);
      return run === undefined ? [] : [run];
    });
  }

  async get(runId: string): Promise<RunResult | undefined> {
    const row = this.#db.prepare("SELECT result FROM runs WHERE id = ?").get(runId);
    return row === undefined ? undefined : parseRow(row.result);
  }

  close(): void {
    this.#db.close();
  }
}

/** RUNS_DB で置き場所を選ぶ。既定は .tasuki/runs.sqlite、memory ならメモリの中（再起動で消える） */
export function runHistoryFromEnv(env: NodeJS.ProcessEnv): SqliteRunHistory {
  const path = env.RUNS_DB ?? "";
  return new SqliteRunHistory(
    path === "memory" ? ":memory:" : path === "" ? ".tasuki/runs.sqlite" : path,
  );
}
