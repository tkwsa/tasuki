import { type Job, type JobQueue, workerTokenFromEnv } from "@tasuki/core/jobs/job.ts";
import { memoryQueue } from "@tasuki/core/jobs/memory-queue.ts";
import { metadataAccessToken } from "@tasuki/gcp/access-token.ts";
import { type CloudTasksConfig, cloudTasksQueue } from "./cloud-tasks.ts";

type QueueConfig = { kind: "memory" } | ({ kind: "cloud-tasks" } & CloudTasksConfig);

/**
 * QUEUE で積み先を選ぶ。未設定か memory なら同じプロセスで動かす。
 * cloud-tasks なら CLOUD_TASKS_QUEUE / WORKER_URL / WORKER_TOKEN が要り、無ければ起動を止める
 */
export function queueConfigFromEnv(env: NodeJS.ProcessEnv): QueueConfig {
  const kind = env.QUEUE ?? "memory";
  if (kind === "memory" || kind === "") {
    return { kind: "memory" };
  }
  if (kind !== "cloud-tasks") {
    throw new Error(`QUEUE は memory か cloud-tasks にする（${kind}）`);
  }
  const queue = env.CLOUD_TASKS_QUEUE ?? "";
  if (!/^projects\/[^/]+\/locations\/[^/]+\/queues\/[^/]+$/.test(queue)) {
    throw new Error("CLOUD_TASKS_QUEUE を projects/<p>/locations/<l>/queues/<q> の形で設定する");
  }
  const workerUrl = env.WORKER_URL ?? "";
  if (!workerUrl.startsWith("https://")) {
    throw new Error("WORKER_URL を Worker の /jobs の https の URL で設定する");
  }
  const serviceAccount = env.CLOUD_TASKS_SERVICE_ACCOUNT;
  return {
    kind: "cloud-tasks",
    queue,
    workerUrl,
    workerToken: workerTokenFromEnv(env),
    ...(serviceAccount === undefined || serviceAccount === "" ? {} : { serviceAccount }),
  };
}

/**
 * QUEUE で選んだキューを作る。memory なら handle を同じプロセスで呼ぶ（handle を持たない Gateway 単独では
 * cloud-tasks にしないと起動を止める）
 */
export function queueFromEnv(
  env: NodeJS.ProcessEnv,
  handle: ((job: Job) => Promise<unknown>) | null,
): JobQueue {
  const config = queueConfigFromEnv(env);
  if (config.kind === "cloud-tasks") {
    return cloudTasksQueue(config, fetch, metadataAccessToken(fetch));
  }
  if (handle === null) {
    throw new Error(
      "Gateway だけで動かすときは QUEUE=cloud-tasks にする（1 プロセスで動かすなら apps/standalone）",
    );
  }
  return memoryQueue(handle);
}
