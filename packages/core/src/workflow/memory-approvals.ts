import type { Approval, ApprovalKey } from "./approval-message.ts";
import type { Approvals } from "./engine/deps.ts";

/** 受け口が、押されたボタンを待っている実行に届ける口。もう待っていなければ false を返す */
export type ApprovalInbox = {
  submit: (key: ApprovalKey, approval: Approval) => Promise<boolean>;
};

/** 同じプロセスの中で返事を待つ。プロセスが止まると待っていた実行は途中で切れ、あとから押しても動かない */
export function memoryApprovals(): Approvals & ApprovalInbox {
  const waiting = new Map<string, (approval: Approval) => void>();
  function nameOf({ runId, stepId }: ApprovalKey): string {
    return `${runId}/${stepId}`;
  }
  return {
    wait(key, timeoutMs) {
      const name = nameOf(key);
      return new Promise(function (resolve) {
        const timer = setTimeout(function expire() {
          waiting.delete(name);
          resolve(null);
        }, timeoutMs);
        waiting.set(name, function answer(approval) {
          clearTimeout(timer);
          waiting.delete(name);
          resolve(approval);
        });
      });
    },
    async submit(key, approval) {
      const answer = waiting.get(nameOf(key));
      answer?.(approval);
      return answer !== undefined;
    },
  };
}
