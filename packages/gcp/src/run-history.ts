import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { LIST_LIMIT, parseRow, type RunHistory } from "@tasuki/core/workflow/history.ts";
import { serializeRun } from "@tasuki/core/workflow/serialize-run.ts";
import type { Firestore } from "./firestore.ts";
import type { Fields } from "./firestore-values.ts";

const COLLECTION = "tasuki_runs";
// 履歴を残す長さ（expireAt に TTL ポリシーを付けたとき）。Job を覚えておく長さとは別に決める
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
// 1 ドキュメントの上限は 1 MiB。ほかの項目の分を空けておく
const MAX_RESULT_BYTES = 1_000_000;

function pathOf(id: string): string {
  return `${COLLECTION}/${encodeURIComponent(id)}`;
}

/** 実行結果を Firestore に残す。どの Worker の実行も、同じ一覧に出る */
export function firestoreRunHistory(db: Firestore, now: () => number = Date.now): RunHistory {
  function toFields(run: RunResult): Fields {
    return {
      workflowId: run.workflowId,
      savedAt: new Date(now()),
      expireAt: new Date(now() + KEEP_MS),
      result: serializeRun(run, MAX_RESULT_BYTES),
    };
  }
  return {
    async add(run) {
      await db.write(pathOf(run.id), toFields(run), null);
    },
    async addIfMissing(run) {
      await db.write(pathOf(run.id), toFields(run), "absent");
    },
    async list(workflowId) {
      const where = { field: "workflowId", op: "EQUAL", value: workflowId ?? "" } as const;
      const documents = await db.query(COLLECTION, {
        ...(workflowId === undefined ? {} : { where }),
        newestBy: "savedAt",
        limit: LIST_LIMIT,
      });
      return documents.flatMap(function read({ fields }) {
        const run = parseRow(fields.result);
        return run === undefined ? [] : [run];
      });
    },
    async get(runId) {
      return parseRow((await db.get(pathOf(runId)))?.fields.result);
    },
  };
}
