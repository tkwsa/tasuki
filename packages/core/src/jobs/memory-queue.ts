import { logEvent } from "../log.ts";
import type { Job, JobQueue } from "./job.ts";

/**
 * 同じプロセスの中で動かすキュー（1 プロセスで動かすときとデモ）。積んだらすぐ返し、動かすのは次の周回にする。
 * 受け口が Slack の 3 秒の応答を待たせないため。プロセスが止まれば積んだものは消える
 */
export function memoryQueue(handle: (job: Job) => Promise<unknown>): JobQueue {
  return {
    async enqueue(job) {
      setTimeout(function runLater() {
        handle(job).catch(function report(error: unknown) {
          const { id, workflowId, source } = job;
          const { message } = error as Error;
          logEvent("error", "job.failed", { jobId: id, workflowId, source, error: message });
        });
      }, 0);
      return "queued";
    },
  };
}
