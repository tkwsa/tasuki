import type { SqlBatch } from "@tasuki/llm/sql-batch.ts";
import type { D1 } from "./platform.ts";

/** D1 の batch は 1 つのトランザクションで、1 つの DB は文を 1 つずつ動かす */
export function d1Batch(db: D1): SqlBatch {
  return async function batch(statements) {
    const prepared = statements.map(function ({ sql, values }) {
      const statement = db.prepare(sql);
      return values.length === 0 ? statement : statement.bind(...values);
    });
    return (await db.batch(prepared)).map(function ({ results }) {
      return results;
    });
  };
}
