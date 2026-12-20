import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { allSteps } from "../edit/step-paths.ts";
import type { NodeStatus } from "../run-status.ts";
import type { LiveRun } from "./live-run.ts";

/** 実行の途中の、グラフのノード（path）ごとの状態。まだ流れてきていないステップは pending */
export function liveStatuses(
  workflow: Workflow,
  steps: LiveRun["statuses"],
): Map<string, NodeStatus> {
  const statuses = new Map<string, NodeStatus>([["trigger", "succeeded"]]);
  for (const { path, step } of allSteps(workflow)) {
    statuses.set(path, steps[step.id] ?? "pending");
  }
  return statuses;
}
