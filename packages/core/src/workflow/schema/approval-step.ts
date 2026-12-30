import * as z from "zod";
import { stepBase } from "./step-base.ts";

// 動かし始めた記録（Cloudflare では 40 日）が消えるより、ずっと短くする
const MAX_TIMEOUT_MINUTES = 7 * 24 * 60;
const DEFAULT_TIMEOUT_MINUTES = 24 * 60;
// ボタンに持たせられる大きさ（2000 文字）に収める
const MAX_APPROVERS = 20;

/** 人が Slack のボタンで承認するまで待つ。却下か期限切れなら、残りを飛ばして（失敗ではなく）終える */
export const approvalStepSchema = z.object({
  ...stepBase,
  type: z.literal("approval"),
  text: z.string().min(1),
  channel: z.string().optional(),
  thread: z.boolean().default(false),
  /** 押せる人の Slack のユーザー ID。省略すると、投稿が見える人なら誰でも押せる */
  approvers: z
    .array(z.string().regex(/^[UW][A-Z0-9]{2,30}$/, "Slack のユーザー ID（U0123456789）にする"))
    .min(1)
    .max(MAX_APPROVERS)
    .optional(),
  timeoutMinutes: z
    .number()
    .int()
    .positive()
    .max(MAX_TIMEOUT_MINUTES)
    .default(DEFAULT_TIMEOUT_MINUTES),
});
