import * as z from "zod";
import type { JsonObject } from "./schema.ts";

/** どの実行の、どのステップの返事か */
export type ApprovalKey = { runId: string; stepId: string };
export type Approval = { decision: "approved" | "rejected"; user: string };

/** Slack の section の文の上限 */
export const MAX_APPROVAL_TEXT = 3000;

const ACTIONS = { tasuki_approve: "approved", tasuki_reject: "rejected" } as const;
/** ボタンの action_id。受け口が、tasuki のボタンだけを受けるのに使う */
export const APPROVAL_ACTION = /^tasuki_(approve|reject)$/;

function section(text: string): JsonObject {
  return { type: "section", text: { type: "mrkdwn", text } };
}

/** 承認と却下のボタンを付けた投稿。押せる人もボタンに持たせ、受け口が定義を読まずに確かめられるようにする */
export function approvalBlocks(text: string, key: ApprovalKey, approvers?: string[]): JsonObject[] {
  const value = JSON.stringify({ ...key, ...(approvers === undefined ? {} : { approvers }) });
  function button(id: keyof typeof ACTIONS, label: string, style: string): JsonObject {
    const caption = { type: "plain_text", text: label };
    return { type: "button", action_id: id, text: caption, style, value };
  }
  const elements = [
    button("tasuki_approve", "承認", "primary"),
    button("tasuki_reject", "却下", "danger"),
  ];
  return [section(text), { type: "actions", elements }];
}

/** 決まったあとの投稿。ボタンを消し、どうなったかを添える */
export function closedBlocks(text: string, note: string): JsonObject[] {
  return [section(text), { type: "context", elements: [{ type: "mrkdwn", text: note }] }];
}

const clickSchema = z.object({
  type: z.literal("block_actions"),
  user: z.object({ id: z.string().min(1) }),
  response_url: z.string().optional(),
  actions: z
    .array(z.object({ action_id: z.enum(["tasuki_approve", "tasuki_reject"]), value: z.string() }))
    .min(1),
});
const valueSchema = z.object({
  runId: z.string(),
  stepId: z.string(),
  approvers: z.array(z.string()).optional(),
});

export type ApprovalClick = ApprovalKey &
  Approval & { approvers?: string[] | undefined; responseUrl?: string | undefined };

/** Slack から届いた、ボタンが押された知らせを読む。tasuki の承認のボタンでなければ null */
export function parseApprovalClick(payload: unknown): ApprovalClick | null {
  const click = clickSchema.safeParse(payload);
  const action = click.data?.actions[0];
  if (!click.success || action === undefined) {
    return null;
  }
  const { user, response_url: responseUrl } = click.data;
  const value = valueSchema.parse(JSON.parse(action.value));
  return { ...value, decision: ACTIONS[action.action_id], user: user.id, responseUrl };
}
