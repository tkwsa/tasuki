import * as z from "zod";
import { isValidCron, regExpPattern } from "./fields.ts";

export const triggerSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("command"),
    command: z.string().regex(/^\/[a-z0-9_-]+$/, "/ で始まるコマンド名にする"),
  }),
  z.object({
    type: z.literal("message"),
    pattern: regExpPattern,
    /** ほかの bot（監視ツールのアラートなど）の投稿でも起動する。tasuki 自身の投稿では起動しない */
    bots: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("mention"),
    pattern: regExpPattern.optional(),
    bots: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("webhook"),
    /** 署名の確かめ方と入力の形。いまは GitHub だけ */
    provider: z.literal("github"),
    /** 受けるイベント（push / issues / issues.opened など）。省略すると全部受ける */
    events: z
      .array(z.string().regex(/^[a-z_]+(\.[a-z_]+)?$/, "push や issues.opened の形にする"))
      .optional(),
    /** 署名の鍵を入れた環境変数の名前（WF_ で始まる） */
    secretEnv: z.string().regex(/^WF_[A-Z0-9_]+$/, "WF_ で始まる環境変数の名前にする"),
  }),
  z
    .object({
      type: z.literal("schedule"),
      cron: z.string().min(1),
      timezone: z.string().optional(),
      channel: z.string().min(1),
    })
    .refine(
      function (trigger) {
        return isValidCron(trigger.cron, trigger.timezone);
      },
      {
        message: "cron 式またはタイムゾーンが不正",
        path: ["cron"],
      },
    ),
]);
