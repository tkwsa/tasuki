import { logEvent } from "@tasuki/core/log.ts";
import { needsDurable } from "@tasuki/core/workflow/engine.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";

/** approval が動かないか、待ちきれない構成なら、起動のときに知らせる（画面だけに使うことがあるので止めない） */
export async function warnApprovals(
  store: Pick<WorkflowStore, "workflows">,
  shared: boolean,
): Promise<void> {
  // K_SERVICE は Cloud Run が付ける。何台かに分かれ、リクエストが無いと止まることがある
  if (!shared && (process.env.K_SERVICE ?? "") === "") {
    return;
  }
  const reason = shared
    ? "RUNS_DB を Firestore で共有しているので、approval は使えない"
    : "Cloud Run では、台が止まるか 2 台以上になると、approval のボタンを押しても続かない";
  for (const { id: workflowId } of (await store.workflows()).filter(needsDurable)) {
    logEvent("warn", "approval.unavailable", { workflowId, reason });
  }
}
