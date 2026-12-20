import * as z from "zod";
import type { RunSource } from "../workflow/engine.ts";
import { jsonObjectSchema } from "../workflow/schema/fields.ts";
import type { JsonObject } from "../workflow/schema.ts";

/**
 * 受け口（Slack・定期実行・Webhook）が作る、共通のイベントの形。どのワークフローを、どの入力で動かすか。
 * 定義そのものは持たず、動かす側がそのときの定義を読む（積んでから動くまでに保存された内容で動かす）
 */
export type Job = {
  workflowId: string;
  trigger: JsonObject;
  source: Exclude<RunSource, "ui">;
  /** 失敗を本人に返す先（Slack のコマンドの response_url） */
  replyUrl?: string;
};

/** 積んだら返る。動かすのはキューの向こう側 */
export type JobQueue = { enqueue: (job: Job) => Promise<void> };

const jobSchema = z.object({
  workflowId: z.string().min(1),
  trigger: jsonObjectSchema,
  source: z.enum(["slack", "schedule", "webhook"]),
  replyUrl: z.string().optional(),
});

/** キューから届いた本文を読む。形が違えば null */
export function parseJob(value: unknown): Job | null {
  const parsed = jobSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  const { replyUrl, ...job } = parsed.data;
  return {
    ...job,
    trigger: job.trigger as JsonObject,
    ...(replyUrl === undefined ? {} : { replyUrl }),
  };
}

/** Gateway（キュー）から Worker へ Job を送るときの合言葉のヘッダー */
export const WORKER_TOKEN_HEADER = "x-tasuki-token";

// 合言葉は総当たりで当てられない長さにする
const MIN_TOKEN_LENGTH = 32;

/** 合言葉（WORKER_TOKEN）。未設定や短いものは起動を止める（誰でも実行を積めるようにしない） */
export function workerTokenFromEnv(env: NodeJS.ProcessEnv): string {
  const token = env.WORKER_TOKEN ?? "";
  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`WORKER_TOKEN を ${MIN_TOKEN_LENGTH} 文字以上で設定する`);
  }
  return token;
}
