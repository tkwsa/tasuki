import {
  type EnqueueResult,
  type Job,
  type JobQueue,
  WORKER_TOKEN_HEADER,
} from "@tasuki/core/jobs/job.ts";

export type CloudTasksConfig = {
  /** projects/<project>/locations/<location>/queues/<queue> */
  queue: string;
  /** Worker の /jobs の URL */
  workerUrl: string;
  /** Worker が確かめる合言葉（x-tasuki-token で送る） */
  workerToken: string;
  /** 付ければ、この service account の OIDC トークンを付けて送る（Cloud Run の認証を通す） */
  serviceAccount?: string;
};

const API = "https://cloudtasks.googleapis.com/v2";

/**
 * Cloud Tasks に積むキュー。タスクの名前を Job の id にするので、同じ Job は 1 回しか積まれない。積んだら返り、Cloud Tasks が Worker の /jobs に届ける（失敗の送り直しはキューの設定で決まる）。
 * accessToken は Cloud Tasks の API を呼ぶトークン（Cloud Run ではメタデータサーバーから取る）
 */
export function cloudTasksQueue(
  config: CloudTasksConfig,
  send: typeof fetch,
  accessToken: () => Promise<string>,
): JobQueue {
  return {
    async enqueue(job: Job): Promise<EnqueueResult> {
      const queuedAt = new Date().toISOString();
      const httpRequest = {
        url: config.workerUrl,
        httpMethod: "POST",
        headers: { "content-type": "application/json", [WORKER_TOKEN_HEADER]: config.workerToken },
        body: Buffer.from(JSON.stringify({ ...job, queuedAt })).toString("base64"),
        ...(config.serviceAccount === undefined
          ? {}
          : {
              oidcToken: {
                serviceAccountEmail: config.serviceAccount,
                // Cloud Run が受ける audience はサービスの URL（パスは含めない）
                audience: new URL(config.workerUrl).origin,
              },
            }),
      };
      const response = await send(`${API}/${config.queue}/tasks`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${await accessToken()}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          task: { name: `${config.queue}/tasks/${job.id}`, httpRequest },
        }),
      });
      if (response.ok) {
        return "queued";
      }
      const reason = await response.text();
      // 409 は ABORTED（競合。積めていない）でも返るので、理由まで見る
      if (response.status === 409 && reason.includes("ALREADY_EXISTS")) {
        return "duplicate";
      }
      throw new Error(`Cloud Tasks に積めなかった（${response.status}）: ${reason}`);
    },
  };
}
