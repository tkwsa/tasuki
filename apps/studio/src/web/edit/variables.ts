import type { RunResult, StepResult } from "@tasuki/core/workflow/engine.ts";
import type { Step, Workflow } from "@tasuki/core/workflow/schema.ts";
import { sampleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { allSteps } from "./step-paths.ts";
import { splitPath } from "./yaml-document.ts";

/** 定義の中のステップ id をすべて（loop の中と onError も）集める */
export function stepIds(workflow: Workflow): Set<string> {
  return new Set(
    allSteps(workflow).map(function (entry) {
      return entry.step.id;
    }),
  );
}

function outputKeys(results: StepResult[] | undefined, id: string): string[] {
  const output = results?.find(function (result) {
    return result.id === id;
  })?.output;
  return typeof output === "object" && output !== null && !Array.isArray(output)
    ? Object.keys(output)
    : [];
}

function stepVariables(steps: Step[], results: StepResult[] | undefined): string[] {
  return steps.flatMap(function (step) {
    const keys = outputKeys(results, step.id).map(function (key) {
      return `steps.${step.id}.${key}`;
    });
    return [`steps.${step.id}`, ...keys];
  });
}

/** path が loop の中なら、item と index と、中の前のステップの出力 */
function loopVariables(loop: Step | undefined, path: string): string[] {
  if (path.split(".").length <= 2 || loop?.type !== "loop") {
    return [];
  }
  const inner = loop.steps.slice(0, splitPath(path).index);
  return ["item", "index", ...stepVariables(inner, undefined)];
}

/**
 * path のステップから引ける値（テンプレートの `{{ }}` に書くパス）。トリガーの入力、前にあるステップの出力、
 * loop の中なら item と index、onError なら error。最後の実行があれば、出力の 1 段目のキーも足す
 */
export function variablesAt(workflow: Workflow, path: string, run: RunResult | null): string[] {
  const trigger = Object.keys(run?.trigger ?? sampleInput(workflow.trigger)).map(function (key) {
    return `trigger.${key}`;
  });
  const parts = path.split(".");
  const top = Number(parts[1]);
  if (parts[0] === "onError") {
    const handlers = workflow.onError?.slice(0, top) ?? [];
    const before = [...stepVariables(workflow.steps, run?.steps), "error.stepId", "error.message"];
    const own = stepVariables(handlers, run?.onError);
    return [...trigger, ...before, ...own, ...loopVariables(workflow.onError?.[top], path)];
  }
  const outer = stepVariables(workflow.steps.slice(0, top), run?.steps);
  return [...trigger, ...outer, ...loopVariables(workflow.steps[top], path)];
}
