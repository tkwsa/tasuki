import { createJobStore } from "@tasuki/core/jobs/create-job-store.ts";
import { sqliteJobRecords } from "@tasuki/core/jobs/job-records-sqlite.ts";
import type { JobStore } from "@tasuki/core/jobs/job-store.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { RunHistory } from "@tasuki/core/workflow/history.ts";
import { openRunsDb, runHistoryFromEnv } from "@tasuki/core/workflow/history-sqlite.ts";
import { firestoreFromEnv, isFirestoreUrl } from "@tasuki/gcp/firestore-config.ts";
import { firestoreJobRecords } from "@tasuki/gcp/job-records.ts";
import { firestoreRunHistory } from "@tasuki/gcp/run-history.ts";

type RunState = {
  history: RunHistory;
  jobs: JobStore;
  /** ほかのプロセスや台と同じ記録を見るか */
  shared: boolean;
};

/** RUNS_DB で、Job の状態と実行履歴の置き場所を選ぶ。片方だけが共有になることは無い */
export function openRunState(env: NodeJS.ProcessEnv, send: typeof fetch = fetch): RunState {
  if (isFirestoreUrl(env.RUNS_DB ?? "")) {
    const db = firestoreFromEnv(env, send);
    const history = firestoreRunHistory(db);
    return {
      history,
      jobs: createJobStore({ records: firestoreJobRecords(db), history }),
      shared: true,
    };
  }
  // K_SERVICE は Cloud Run が付ける。ファイルは再起動で消え、台どうしでも共有されない
  if ((env.K_SERVICE ?? "") !== "") {
    const reason =
      "Cloud Run では RUNS_DB のファイルが台ごとに別で、再起動で消える。同じ Job が二重に動くことがあるので、RUNS_DB を firestore://projects/<p>/databases/<d> にする";
    logEvent("warn", "state.not_shared", { reason });
  }
  const history = runHistoryFromEnv(env);
  const records = sqliteJobRecords(openRunsDb(env));
  return { history, jobs: createJobStore({ records, history }), shared: false };
}
