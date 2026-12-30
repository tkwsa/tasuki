import type { WorkflowStep } from "cloudflare:workers";
import type { Approval } from "@tasuki/core/workflow/approval-message.ts";
import type { Approvals } from "@tasuki/core/workflow/engine.ts";
import type { ApprovalInbox } from "@tasuki/core/workflow/memory-approvals.ts";
import type { JobsBinding } from "./platform.ts";

// 終わった instance。返事を送っても受け取らない
const ENDED = new Set(["complete", "errored", "terminated"]);
// 使える文字は英数字と - _、長さは 100 文字まで
const MAX_TYPE_LENGTH = 100;

/** ステップごとの返事の種類。同じ実行に approval が 2 つあっても混ざらない */
async function eventType(stepId: string): Promise<string> {
  const type = `approval-${stepId}`;
  if (type.length <= MAX_TYPE_LENGTH) {
    return type;
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stepId));
  const hex = Array.from(new Uint8Array(digest), function byte(value) {
    return value.toString(16).padStart(2, "0");
  });
  return `approval_${hex.join("")}`;
}

/** 返事を Workflows の event で待つ。落ちても続きから待つ */
export function instanceApprovals(step: WorkflowStep): Approvals {
  return {
    async wait({ stepId }, timeout) {
      const type = await eventType(stepId);
      try {
        return (await step.waitForEvent<Approval>(`approval:${stepId}`, { type, timeout })).payload;
      } catch (error) {
        // 期限切れは例外で届く。ほかの失敗まで期限切れと言わない
        if (/time[d ]*out/i.test(`${(error as Error).name} ${(error as Error).message}`)) {
          return null;
        }
        throw error;
      }
    },
  };
}

/** 押されたボタンを、待っている instance に届ける */
export function jobInbox(jobs: JobsBinding): ApprovalInbox {
  return {
    async submit({ runId, stepId }, approval) {
      const instance = await jobs.get(runId).catch(function missing(error: unknown) {
        if (String(error).includes("not_found")) {
          return null;
        }
        throw error;
      });
      if (instance === null || ENDED.has((await instance.status()).status)) {
        return false;
      }
      await instance.sendEvent({ type: await eventType(stepId), payload: approval });
      return true;
    },
  };
}
