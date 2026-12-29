import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { allSteps } from "../edit/step-paths.ts";
import type { Pins } from "./pins.ts";

export type LlmCost = "billed" | "maybe" | null;

/**
 * 実際に呼ぶテスト実行で LLM の料金がかかるか。until があれば、その path まで動かすときのこと。
 * 固定した出力のあるステップ（loop なら中も）は動かないので数えない。onError は失敗したら動くので数える。
 * 呼んだ先のワークフローの中は分からないので maybe にする
 */
export function llmCost(workflow: Workflow | null, pins: Pins, until?: string): LlmCost {
  const types = new Set<string>();
  let reached = false;
  let pinnedLoop: string | null = null;
  for (const { path, step } of workflow === null ? [] : allSteps(workflow)) {
    // until が loop なら中まで動く
    const inUntil = path === until || path.startsWith(`${until}.`);
    const runs = !reached || inUntil || path.startsWith("onError.");
    reached ||= path === until;
    const pinned = Object.hasOwn(pins, step.id);
    const inPinned = pinnedLoop !== null && path.startsWith(`${pinnedLoop}.`);
    if (pinned && step.type === "loop") {
      pinnedLoop = path;
    }
    if (runs && !pinned && !inPinned) {
      types.add(step.type);
    }
  }
  if (types.has("llm")) {
    return "billed";
  }
  return types.has("workflow") ? "maybe" : null;
}
