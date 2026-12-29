import { logEvent } from "../log.ts";
import type { JobQueue } from "./job.ts";

/** 積んだ・重複していた・積めなかったをログに残すキュー。受け口が受けたのに動かなかったものを、あとから追えるようにする */
export function loggedQueue(queue: JobQueue): JobQueue {
  return {
    async enqueue(job) {
      const fields = { jobId: job.id, workflowId: job.workflowId, source: job.source };
      try {
        const result = await queue.enqueue(job);
        logEvent("info", `job.${result}`, fields);
        return result;
      } catch (error) {
        logEvent("error", "job.enqueue_failed", { ...fields, error: (error as Error).message });
        throw error;
      }
    },
  };
}
