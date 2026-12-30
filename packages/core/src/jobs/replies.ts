import type { RunResult } from "@tasuki/core/workflow/engine.ts";

/**
 * コマンドで動かしたワークフローのうち、失敗を本人に返すものの文。
 * onError が知らせ終えたなら、同じ失敗を本人にもう一度は返さない
 */
export function failureReplies(runs: RunResult[]): string[] {
  return runs.flatMap(function (result) {
    if (result.error === undefined) {
      return [];
    }
    const reported =
      result.onError?.every(function (step) {
        return step.status !== "failed";
      }) === true;
    if (reported) {
      return [];
    }
    const { stepId, message } = result.error;
    const reason =
      result.cause === undefined || result.cause === "unknown-outcome"
        ? `${stepId} ${message}`
        : message;
    return [`ワークフロー「${result.workflowName}」が失敗した: ${reason}`];
  });
}
