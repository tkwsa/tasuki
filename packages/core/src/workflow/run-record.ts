import { logEvent } from "../log.ts";
import type { RunResult } from "./engine.ts";
import type { RunHistory } from "./history.ts";

// 一時的に書けないだけなら残せるよう、間を空けてやり直す
const RETRY_DELAYS_MS = [200, 1000];

/**
 * 履歴に残す。残せなくても投げない（投げると Job の失敗になり、キューが送り直して副作用が重なる）。
 * 同じ id で書き直すので、やり直しても 1 件のまま。ワークフローの成否とは別の出来事としてログに残す
 */
async function save(history: Pick<RunHistory, "add">, run: RunResult): Promise<void> {
  for (const delay of [...RETRY_DELAYS_MS, null]) {
    try {
      await history.add(run);
      return;
    } catch (error) {
      if (delay === null) {
        logEvent("error", "run.history_failed", {
          runId: run.id,
          workflowId: run.workflowId,
          status: run.status,
          error: (error as Error).message,
        });
        return;
      }
      await new Promise(function (resolve) {
        setTimeout(resolve, delay);
      });
    }
  }
}

/** 終わった実行をログと履歴に残す。本番の失敗は error で出すので、重さで拾える */
export async function recordRun(history: Pick<RunHistory, "add">, run: RunResult): Promise<void> {
  const failedOnError = run.onError?.find(function (step) {
    return step.status === "failed";
  });
  const failedStep = run.steps.find(function (step) {
    return step.id === run.error?.stepId;
  });
  const failed = run.status === "failed" && run.mode === "live";
  logEvent(failed ? "error" : "info", "run.finished", {
    runId: run.id,
    workflowId: run.workflowId,
    version: run.workflowVersion,
    mode: run.mode,
    source: run.source,
    status: run.status,
    cause: run.cause,
    durationMs: Date.parse(run.finishedAt) - Date.parse(run.startedAt),
    stepId: run.error?.stepId,
    failure: failedStep?.failure,
    error: run.error?.message,
    // 失敗の通知（onError）も届かなかった
    onErrorFailed:
      failedOnError === undefined ? undefined : `${failedOnError.id}: ${failedOnError.error ?? ""}`,
  });
  await save(history, run);
}
