import type { RunResult, StepResult } from "@tasuki/core/workflow/engine.ts";
import type { Step, Workflow } from "@tasuki/core/workflow/schema.ts";
import type { LiveStatus } from "./debug/live-run.ts";
import { stepAt } from "./edit/step-paths.ts";

/** グラフのノードの状態。実行の途中は pending（まだ）・running・waiting（wait の途中）も出す */
export type NodeStatus = LiveStatus | "pending";

/** loop の中の 1 ステップの状態。どこかの要素で失敗していれば failed、どこかで動いていれば succeeded */
function innerStatus(iterations: StepResult["iterations"], id: string): NodeStatus | undefined {
  const results = (iterations ?? []).flatMap(function (iteration) {
    return iteration.steps.filter(function (step) {
      return step.id === id;
    });
  });
  for (const status of ["failed", "succeeded", "skipped"] as const) {
    if (
      results.some(function (result) {
        return result.status === status;
      })
    ) {
      return status;
    }
  }
  return undefined;
}

function collect(
  statuses: Map<string, NodeStatus>,
  steps: Step[],
  results: StepResult[],
  prefix: string,
): void {
  steps.forEach(function (step, index) {
    const path = `${prefix}.${index}`;
    const result = results.find(function (candidate) {
      return candidate.id === step.id;
    });
    if (result === undefined) {
      return;
    }
    statuses.set(path, result.status);
    if (step.type === "loop") {
      step.steps.forEach(function (inner, innerIndex) {
        const status = innerStatus(result.iterations, inner.id);
        if (status !== undefined) {
          statuses.set(`${path}.steps.${innerIndex}`, status);
        }
      });
    }
  });
}

/** 実行結果を、グラフのノード（path）ごとの状態にする。結果に無いノードは含めない */
export function runStatuses(workflow: Workflow, run: RunResult): Map<string, NodeStatus> {
  const statuses = new Map<string, NodeStatus>([["trigger", "succeeded"]]);
  collect(statuses, workflow.steps, run.steps, "steps");
  if (workflow.onError !== undefined && run.onError !== undefined) {
    collect(statuses, workflow.onError, run.onError, "onError");
  }
  return statuses;
}

function byId(results: StepResult[] | undefined, id: string | undefined): StepResult | undefined {
  return results?.find(function (result) {
    return result.id === id;
  });
}

/**
 * path のステップの結果。loop の中のステップは要素ごとに結果があるので、失敗した回、無ければ最後に動いた回を選び、
 * 何件目かも返す
 */
export function outcomeAt(
  workflow: Workflow,
  run: RunResult,
  path: string,
): { step: StepResult; index?: number } | null {
  const [seq, top, , inner] = path.split(".");
  const results = seq === "onError" ? run.onError : run.steps;
  const outer = byId(results, stepAt(workflow, `${seq}.${top}`)?.id);
  if (inner === undefined) {
    return outer === undefined ? null : { step: outer };
  }
  const id = stepAt(workflow, path)?.id;
  const found = (outer?.iterations ?? []).flatMap(function ({ index, steps }) {
    const step = byId(steps, id);
    return step === undefined ? [] : [{ step, index }];
  });
  function lastOf(status: StepResult["status"]) {
    return found.findLast(function ({ step }) {
      return step.status === status;
    });
  }
  return lastOf("failed") ?? lastOf("succeeded") ?? found.at(-1) ?? null;
}
