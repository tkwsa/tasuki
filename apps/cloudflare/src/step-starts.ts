import type { D1 } from "./platform.ts";

// Workflows が instance を残すのは最長 30 日。それより長く覚える
const KEEP_MS = 40 * 24 * 60 * 60 * 1000;

const CREATE = [
  "CREATE TABLE IF NOT EXISTS step_starts (run_id TEXT NOT NULL, name TEXT NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY (run_id, name))",
  "CREATE INDEX IF NOT EXISTS step_starts_by_time ON step_starts (started_at)",
];

export type StepStarts = {
  /** テーブルを用意し、古い印を消す。実行ごとに 1 回呼ぶ */
  prepare: () => Promise<void>;
  /** 動かし始める印を付ける。もう付いていれば false（前に動かし始めている） */
  mark: (name: string) => Promise<boolean>;
};

/** 外を呼び始めたステップの印を D1 に残す。結果より先に残すので、結果が無くても始めたことが分かる */
export function stepStarts(db: D1, runId: string): StepStarts {
  return {
    async prepare() {
      const statements = CREATE.map(function (sql) {
        return db.prepare(sql);
      });
      await db.batch(statements);
      await db
        .prepare("DELETE FROM step_starts WHERE started_at < ?")
        .bind(Date.now() - KEEP_MS)
        .all();
    },
    async mark(name) {
      const insert = db.prepare(
        "INSERT OR IGNORE INTO step_starts (run_id, name, started_at) VALUES (?, ?, ?) RETURNING name AS result",
      );
      const { results } = await insert.bind(runId, name, Date.now()).all();
      return results.length > 0;
    },
  };
}
