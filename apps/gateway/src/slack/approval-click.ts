import { isReplyUrl } from "@tasuki/core/jobs/reply-failure.ts";
import { logEvent } from "@tasuki/core/log.ts";
import { parseApprovalClick } from "@tasuki/core/workflow/approval-message.ts";
import type { ApprovalInbox } from "@tasuki/core/workflow/memory-approvals.ts";

/** ボタンが押された知らせ（Slack の署名は確かめ終えている）を、待っている実行に届ける。届けられなければ投げる */
export type OnClick = (payload: unknown) => Promise<void>;

export function approvalClick(inbox: ApprovalInbox, send: typeof fetch): OnClick {
  /** 押した本人だけに見える返事。返せなくても、届けた結果は変えない */
  async function tell(url: string | undefined, text: string): Promise<void> {
    if (!isReplyUrl(url)) {
      return;
    }
    const body = JSON.stringify({ response_type: "ephemeral", replace_original: false, text });
    const headers = { "content-type": "application/json" };
    await send(url, { method: "POST", headers, body }).catch(function report(error: unknown) {
      logEvent("warn", "approval.reply_failed", { error: (error as Error).message });
    });
  }
  return async function onClick(payload) {
    const click = parseApprovalClick(payload);
    if (click === null) {
      return;
    }
    const { runId, stepId, decision, user, approvers, responseUrl } = click;
    if (approvers !== undefined && !approvers.includes(user)) {
      logEvent("warn", "approval.denied", { runId, stepId });
      await tell(responseUrl, "この承認のボタンを押せる人に入っていない");
      return;
    }
    const accepted = await inbox.submit({ runId, stepId }, { decision, user });
    logEvent("info", accepted ? "approval.received" : "approval.too_late", {
      runId,
      stepId,
      decision,
    });
    if (!accepted) {
      await tell(
        responseUrl,
        "もう待っていないので、何も動かさなかった（決まったあとか、実行が止まっている）",
      );
    }
  };
}
