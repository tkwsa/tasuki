import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { allSteps } from "../edit/step-paths.ts";
import type { Pins } from "./pins.ts";

/**
 * 実際に呼ぶテスト実行で LLM の料金がかかるか。固定した出力のある llm は呼ばないので数えない。
 * 呼んだ先のワークフローの中は分からないので maybe にする
 */
export function llmCost(workflow: Workflow | null, pins: Pins): "billed" | "maybe" | null {
  const called = (workflow === null ? [] : allSteps(workflow)).filter(function notPinned({ step }) {
    return !Object.hasOwn(pins, step.id);
  });
  function has(type: "llm" | "workflow"): boolean {
    return called.some(function sameType({ step }) {
      return step.type === type;
    });
  }
  if (has("llm")) {
    return "billed";
  }
  return has("workflow") ? "maybe" : null;
}
