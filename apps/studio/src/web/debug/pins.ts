import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import type { JsonValue, Workflow } from "@tasuki/core/workflow/schema.ts";
import { allSteps } from "../edit/step-paths.ts";

/** ステップ id ごとの固定した出力 */
export type Pins = Record<string, JsonValue>;

const PREFIX = "tasuki.pins.";

/** 固定した出力はブラウザにだけ置く（定義の YAML には書かない。Git に入れる値ではないので） */
export function loadPins(workflowId: string | null): Pins {
  if (workflowId === null) {
    return {};
  }
  try {
    const stored = JSON.parse(localStorage.getItem(PREFIX + workflowId) ?? "{}") as JsonValue;
    return typeof stored === "object" && stored !== null && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
}

export function savePins(workflowId: string | null, pins: Pins): void {
  if (workflowId === null) {
    return;
  }
  try {
    localStorage.setItem(PREFIX + workflowId, JSON.stringify(pins));
  } catch {
    // 保存できない（容量・プライベートモード）ときは、この画面のあいだだけ持つ
  }
}

/** 最後の実行で、上の段のステップが出した出力（loop の中の出力は要素ごとなので含めない） */
export function lastOutput(run: RunResult | null, id: string): JsonValue | undefined {
  const step = run?.steps.find(function (result) {
    return result.id === id && result.status === "succeeded";
  });
  return step?.output;
}

/**
 * 「このステップだけ試す」ときの固定した出力。path より前のステップ（path を中に持つ loop は除く）は、
 * 最後の実行の出力を使って動かさない。自分で固定したものはそちらを優先する（自分と、自分を中に持つ loop の分は外す）
 */
export function pinsBefore(
  workflow: Workflow,
  path: string,
  run: RunResult | null,
  pins: Pins,
): Pins {
  const before: Pins = {};
  for (const entry of allSteps(workflow)) {
    if (entry.path === path) {
      break;
    }
    const output = lastOutput(run, entry.step.id);
    if (!path.startsWith(`${entry.path}.`) && output !== undefined) {
      before[entry.step.id] = output;
    }
  }
  // 自分と、自分を中に持つ loop は動かす（固定していると、そのステップまで届かない）
  const own: Pins = { ...pins };
  for (const entry of allSteps(workflow)) {
    if (entry.path === path || path.startsWith(`${entry.path}.`)) {
      delete own[entry.step.id];
    }
  }
  return { ...before, ...own };
}
