import { cloudTasksQueue, metadataAccessToken } from "./cloud-tasks.ts";
import type { Job, JobQueue } from "./job.ts";
import { memoryQueue } from "./memory-queue.ts";
import type { QueueConfig } from "./queue-config.ts";

/** 設定に合うキューを作る。memory なら handle を同じプロセスで呼ぶ（handle が無ければ作れない） */
export function createQueue(
  config: QueueConfig,
  handle: ((job: Job) => Promise<unknown>) | null,
): JobQueue {
  if (config.kind === "cloud-tasks") {
    return cloudTasksQueue(config, fetch, metadataAccessToken(fetch));
  }
  if (handle === null) {
    throw new Error("ここでは動かす仕組みを持たないので、QUEUE=cloud-tasks にする");
  }
  return memoryQueue(handle);
}
