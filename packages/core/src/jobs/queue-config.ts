import type { CloudTasksConfig } from "./cloud-tasks.ts";

export type QueueConfig = { kind: "memory" } | ({ kind: "cloud-tasks" } & CloudTasksConfig);

// 合言葉は総当たりで当てられない長さにする
const MIN_TOKEN_LENGTH = 32;

/** Worker が受ける合言葉。未設定や短いものは起動を止める（誰でも実行を積めるようにしない） */
export function workerTokenFromEnv(env: NodeJS.ProcessEnv): string {
  const token = env.WORKER_TOKEN ?? "";
  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`WORKER_TOKEN を ${MIN_TOKEN_LENGTH} 文字以上で設定する`);
  }
  return token;
}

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
