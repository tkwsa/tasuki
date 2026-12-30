import { logEvent } from "../../log.ts";
import {
  type Approval,
  approvalBlocks,
  closedBlocks,
  MAX_APPROVAL_TEXT,
} from "../approval-message.ts";
import type { ApprovalStep, JsonObject } from "../schema.ts";
import type { PostedMessage } from "./deps.ts";
import { RejectedError, UnknownOutcomeError } from "./durable.ts";
import { type Runtime, StepError, type StepOutcome } from "./runtime.ts";
import { slackTarget } from "./slack.ts";

/** 投稿の結果。途中から動かし直しても投稿し直さないよう、失敗も値にして残す */
type Posted = { message: PostedMessage } | { error: string; unknown: boolean };

function describe(approval: Approval | null): string {
  if (approval === null) {
    return "期限が過ぎたので、ここで終わった";
  }
  return `<@${approval.user}> が${approval.decision === "approved" ? "承認した" : "却下した"}`;
}

/**
 * approval: ボタン付きで投稿し、押されるか期限が過ぎるまで待つ。承認なら次へ進み、それ以外は残りを飛ばして終える。
 * 結果を残しながら動かすときは、投稿と書き換えを別々に残し、待っているあいだに落ちても続きから待つ
 */
export async function runApproval(
  step: ApprovalStep,
  context: JsonObject,
  { deps, runId }: Runtime,
): Promise<StepOutcome> {
  const { input, message, slack } = slackTarget(step, context, deps);
  const { approvals, durable } = deps;
  if (approvals === undefined) {
    throw new StepError("この動かし方では approval を使えない（docs/guarantees を見る）", input);
  }
  const { text } = message;
  if (text.length > MAX_APPROVAL_TEXT) {
    throw new StepError(
      `text は ${MAX_APPROVAL_TEXT} 文字までにする（${text.length} 文字）`,
      input,
    );
  }
  async function once<T>(name: string, work: () => Promise<T>): Promise<T> {
    return durable === undefined ? work() : durable.once(name, work);
  }

  const key = { runId, stepId: step.id };
  const blocks = approvalBlocks(text, key, step.approvers);
  const posted = await once(step.id, async function post(): Promise<Posted> {
    try {
      return { message: await slack.postMessage({ ...message, blocks }) };
    } catch (error) {
      // 残しながら動かすときだけ、slack.post と同じく「済んだか不明」を分ける
      const unknown = durable !== undefined && !(error instanceof RejectedError);
      return { error: (error as Error).message, unknown };
    }
  });
  if ("error" in posted) {
    throw posted.unknown
      ? new UnknownOutcomeError(posted.error)
      : new StepError(posted.error, input);
  }

  const approval = await approvals.wait(key, step.timeoutMinutes * 60_000);
  const decision = approval?.decision ?? "expired";
  const user = approval?.user ?? null;
  const { channel, ts, dryRun } = posted.message;
  const note = describe(approval);
  // 決まったことは変わらないので、書き換えられなくても続ける
  await once(`${step.id}/close`, async function close(): Promise<string> {
    if (dryRun !== true) {
      logEvent("info", "approval.decided", { ...key, decision, user: approval?.user });
    }
    try {
      const update = { channel, ts, text: `${text}\n${note}`, blocks: closedBlocks(text, note) };
      await slack.updateMessage?.(update);
      return "updated";
    } catch (error) {
      return (error as Error).message;
    }
  }).catch(function ignore() {
    return "unknown";
  });

  const output: JsonObject = { decision, user, channel, ts };
  if (dryRun === true) {
    output.dryRun = true;
  }
  return decision === "approved" ? { input, output } : { input, output, stop: true };
}
