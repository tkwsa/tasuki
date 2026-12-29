import type { DatabaseSync } from "node:sqlite";
import { logEvent } from "../log.ts";
import { openRunsDb } from "../workflow/history-sqlite.ts";

/** その id の Job を動かしてよいか。初めてなら true を返し、同じ id には二度と true を返さない */
export type ClaimJob = (jobId: string) => Promise<boolean>;

// Slack の送り直し（最長 24 時間）と GitHub の手での再配信（3 日以内）より長く覚えておく
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** 動かし始めた Job の id を SQLite に残す。同じファイルを使うプロセスどうしなら、同時に来ても 1 つだけが取れる */
export function sqliteClaims(db: DatabaseSync, now: () => number = Date.now): ClaimJob {
  db.exec(
    "CREATE TABLE IF NOT EXISTS job_claims (id TEXT PRIMARY KEY, claimed_at INTEGER NOT NULL)",
  );
  const forget = db.prepare("DELETE FROM job_claims WHERE claimed_at < ?");
  const insert = db.prepare("INSERT OR IGNORE INTO job_claims (id, claimed_at) VALUES (?, ?)");
  return async function claim(jobId) {
    forget.run(now() - KEEP_MS);
    return Number(insert.run(jobId, now()).changes) === 1;
  };
}

/**
 * 確かめられないとき（ディスクが一杯など）は、ログに残して動かす。応答を返し終えた Job は届き直さないので、
 * 止めると失われる。キューが送り直してくれるところでは使わない
 */
export function claimOrRun(claim: ClaimJob): ClaimJob {
  return function (jobId) {
    return claim(jobId).catch(function report(error: unknown) {
      logEvent("error", "job.claim_failed", { jobId, error: (error as Error).message });
      return true;
    });
  };
}

/** 実行履歴と同じ場所（RUNS_DB）に残す */
export function jobClaimsFromEnv(env: NodeJS.ProcessEnv): ClaimJob {
  return sqliteClaims(openRunsDb(env));
}
