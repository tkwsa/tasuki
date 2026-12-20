import * as z from "zod";
import type { RunSource } from "../workflow/engine.ts";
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

const jsonObject = z.record(z.string(), z.json());

const jobSchema = z.object({
  workflowId: z.string().min(1),
  trigger: jsonObject,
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
