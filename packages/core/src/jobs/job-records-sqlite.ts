import type { DatabaseSync } from "node:sqlite";
import type { JobRecord, JobRecords, StoredJob } from "./job-store.ts";

// Slack の送り直し（最長 24 時間）と GitHub の手での再配信（3 日以内）より長く覚えておく
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** 状態を残していなかったころの行。動かしたことだけが分かり、もう一度は動かさない */
function oldRecord(id: string, claimedAt: number): JobRecord {
  const at = new Date(claimedAt).toISOString();
  const known = { state: "succeeded", attempt: "", deliveries: 1 } as const;
  return { id, workflowId: "", source: "slack", ...known, startedAt: at, updatedAt: at };
}

/** 前の版が作った表にも列を足して使う（前の版に戻しても、同じ表で二重の実行を止められる） */
function openTable(db: DatabaseSync): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS job_claims (id TEXT PRIMARY KEY, claimed_at INTEGER NOT NULL)",
  );
  const columns = db
    .prepare("PRAGMA table_info(job_claims)")
    .all()
    .map(function name(column) {
      return column.name;
    });
  if (!columns.includes("record")) {
    db.exec(`
      ALTER TABLE job_claims ADD COLUMN lease_until INTEGER;
      ALTER TABLE job_claims ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE job_claims ADD COLUMN record TEXT;
    `);
  }
}

/** Job の記録を SQLite に残す。同じファイルを使うプロセスどうしなら、同時に来ても 1 つだけが作れる */
export function sqliteJobRecords(db: DatabaseSync, now: () => number = Date.now): JobRecords {
  db.exec("BEGIN IMMEDIATE");
  try {
    openTable(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  // 動いている最中のもの（approval で何日も待つことがある）は、古くても消さない
  const forget = db.prepare("DELETE FROM job_claims WHERE claimed_at < ? AND lease_until IS NULL");
  const insert = db.prepare(
    "INSERT OR IGNORE INTO job_claims (id, claimed_at, lease_until, record) VALUES (?, ?, ?, ?)",
  );
  const update = db.prepare(
    "UPDATE job_claims SET lease_until = ?, record = ?, revision = revision + 1 WHERE id = ? AND revision = ?",
  );
  const byId = db.prepare("SELECT * FROM job_claims WHERE id = ?");
  const byLease = db.prepare("SELECT * FROM job_claims WHERE lease_until < ?");
  function read(row: Record<string, unknown>): StoredJob {
    const record =
      typeof row.record === "string"
        ? (JSON.parse(row.record) as JobRecord)
        : oldRecord(String(row.id), Number(row.claimed_at));
    return { record, revision: String(row.revision) };
  }
  return {
    async create(record) {
      forget.run(now() - KEEP_MS);
      const lease = record.leaseUntil ?? null;
      return Number(insert.run(record.id, now(), lease, JSON.stringify(record)).changes) === 1;
    },
    async get(id) {
      const row = byId.get(id);
      return row === undefined ? undefined : read(row);
    },
    async replace(record, revision) {
      const lease = record.leaseUntil ?? null;
      const json = JSON.stringify(record);
      return Number(update.run(lease, json, record.id, Number(revision)).changes) === 1;
    },
    async expired(at) {
      return byLease.all(at).map(read);
    },
  };
}
