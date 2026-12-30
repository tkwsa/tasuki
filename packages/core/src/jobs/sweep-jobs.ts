import { logEvent } from "../log.ts";
import type { RunHistory } from "../workflow/history.ts";
import { failedRun } from "./failed-run.ts";
import type { JobRecord, JobRecords, StoredJob } from "./job-store.ts";

const INTERRUPTED =
  "途中で切れた（動かしていたプロセスから終わりが届かない）。どこまで動いたか分からないので、自動では動かし直さない";

function interruptedRun(record: JobRecord) {
  const { id, workflowId, source, trigger = {}, startedAt, version } = record;
  const job = { id, workflowId, source, trigger };
  return failedRun(job, "interrupted", INTERRUPTED, { startedAt, version });
}

/**
 * 期限が過ぎた記録を 1 つ閉じる。履歴に結果があれば（結果を残したあとに切れた）それに合わせ、
 * 無ければ途中で切れたことを履歴に残す。先に履歴へ書くので、この途中で落ちても次に拾える
 */
async function close(
  records: JobRecords,
  history: Pick<RunHistory, "get" | "addIfMissing">,
  { record, revision }: StoredJob,
  now: number,
): Promise<void> {
  const { id: runId, workflowId, source } = record;
  const known = await history.get(runId);
  if (known === undefined) {
    await history.addIfMissing(interruptedRun(record));
  }
  // 前に見つけたときに、履歴にだけ書けていることもある
  const interrupted = known === undefined || known.cause === "interrupted";
  const { leaseUntil: _lease, trigger, ...rest } = record;
  const at = new Date(now).toISOString();
  const closed: JobRecord = {
    ...rest,
    state: interrupted ? "interrupted" : known.status,
    updatedAt: at,
    finishedAt: at,
    ...(interrupted && trigger !== undefined ? { trigger } : {}),
  };
  // 同時に見つけたプロセスや、動かしていた本人が先に書いたら、そちらに任せる
  if ((await records.replace(closed, revision)) && interrupted) {
    logEvent("error", "run.interrupted", { runId, workflowId, source, error: INTERRUPTED });
  }
}

/** 期限が過ぎた記録を閉じる。閉じられないものがあっても、残りは続ける */
export async function sweepExpired(
  records: JobRecords,
  history: Pick<RunHistory, "get" | "addIfMissing">,
  now: number,
): Promise<void> {
  for (const stored of await records.expired(now)) {
    const { id: jobId, workflowId } = stored.record;
    await close(records, history, stored, now).catch(function report(error: unknown) {
      const { message } = error as Error;
      logEvent("error", "job.sweep_failed", { jobId, workflowId, error: message });
    });
  }
}
