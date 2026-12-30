import type { DatabaseSync } from "node:sqlite";

export type SqlStatement = { sql: string; values: (string | number)[] };
/** 文を順に、まとめて 1 つのトランザクションで動かす。結果の列は result だけを使う */
export type SqlBatch = (statements: SqlStatement[]) => Promise<{ result?: unknown }[][]>;

/** 手元の SQLite。同じファイルを開いたプロセスどうしで共有できる */
export function sqliteBatch(db: DatabaseSync): SqlBatch {
  return async function batch(statements) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map(function ({ sql, values }) {
        return db.prepare(sql).all(...values);
      });
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
}
