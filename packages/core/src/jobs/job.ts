import * as z from "zod";
import type { RunSource } from "../workflow/engine.ts";
import { jsonObjectSchema } from "../workflow/schema/fields.ts";
import type { JsonObject } from "../workflow/schema.ts";

/**
 * 受け口（Slack・定期実行・Webhook）が作る、共通のイベントの形。どのワークフローを、どの入力で動かすか。
 * 定義そのものは持たず、動かす側がそのときの定義を読む。version があれば、同じ版かどうかを確かめてから動かす
 */
export type Job = {
  /** イベントとワークフローの組で決まる（job-id.ts）。同じ id の Job は 1 回だけ動かす */
  id: string;
  workflowId: string;
  /** 積むときに見た定義の版。Cloud Scheduler など、版を知らないものが積んだときは無い */
  version?: string;
  trigger: JsonObject;
  source: Exclude<RunSource, "ui">;
  /** キューに積んだ時刻（ISO 8601）。同じプロセスの中のキューでは付けない */
  queuedAt?: string;
  /** 失敗を本人に返す先（Slack のコマンドの response_url） */
  replyUrl?: string;
};

/** duplicate は、同じ id がもう積んであったので積まなかった */
export type EnqueueResult = "queued" | "duplicate";

/** 積んだら返る。動かすのはキューの向こう側。積めたか分からないときは投げる（もう一度積んでも重ならない） */
export type JobQueue = { enqueue: (job: Job) => Promise<EnqueueResult> };

/** 外から届いた Job。Cloud Scheduler など tasuki 以外が送るものには id が無い */
export type ReceivedJob = Omit<Job, "id"> & { id?: string };

const jobSchema = z.object({
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,100}$/)
    .optional(),
  workflowId: z.string().min(1),
  version: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional(),
  trigger: jsonObjectSchema,
  source: z.enum(["slack", "schedule", "webhook"]),
  queuedAt: z.string().optional(),
  replyUrl: z.string().optional(),
});

/** キューから届いた本文を読む。形が違えば null */
export function parseJob(value: unknown): ReceivedJob | null {
  const parsed = jobSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  const { id, version, queuedAt, replyUrl, ...job } = parsed.data;
  return {
    ...job,
    trigger: job.trigger as JsonObject,
    ...(id === undefined ? {} : { id }),
    ...(version === undefined ? {} : { version }),
    ...(queuedAt === undefined ? {} : { queuedAt }),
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
