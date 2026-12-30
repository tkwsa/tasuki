import type { Step, Workflow } from "@tasuki/core/workflow/schema.ts";
import { referencedPaths } from "@tasuki/core/workflow/template.ts";
import { allSteps } from "./step-paths.ts";

/**
 * 引けない理由。missing はそのステップが無い、later は後ろにある、self は自分（か自分を中に持つ loop）、
 * inLoop は別の loop の中、noItem は loop の外の item / index、noError は onError の外の error、name は名前の間違い
 */
export type Problem = "missing" | "later" | "self" | "inLoop" | "noItem" | "noError" | "name";

/** 値が引けない参照。path はそれを書いているステップ、reference は書いてあるパス */
export type BrokenReference = { path: string; reference: string; problem: Problem };

/** ステップに書いてある文字列をすべて（loop の中のステップは別に調べるので除く） */
function stringsIn(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (typeof value !== "object" || value === null) {
    return [];
  }
  // matches の相手は正規表現で、テンプレートとして描画されない
  const { operand, ...rest } = value as { operand?: unknown; operator?: unknown };
  const skipped = rest.operator === "matches";
  return Object.values(skipped ? rest : { ...rest, operand }).flatMap(stringsIn);
}

function ownStrings(step: Step): string[] {
  // model と timezone は描画されない
  return stringsIn({ ...step, steps: [], model: "", timezone: "" });
}

/** at のステップから、target のステップの出力を引けるか */
function stepProblem(at: string, target: string | undefined): Problem | null {
  if (target === undefined) {
    return "missing";
  }
  if (at === target || at.startsWith(`${target}.`)) {
    return "self";
  }
  const [from, to] = [at.split("."), target.split(".")];
  const sameLoop = from.length > 2 && from.slice(0, 2).join() === to.slice(0, 2).join();
  if (to.length > 2 && !sameLoop) {
    return "inLoop";
  }
  if (from[0] !== to[0]) {
    // onError は steps がどこまで進んでいても動くので、steps はどれも引ける
    return from[0] === "onError" ? null : "later";
  }
  const place = sameLoop ? 3 : 1;
  return Number(to[place]) < Number(from[place]) ? null : "later";
}

function problemOf(at: string, reference: string, paths: Map<string, string>): Problem | null {
  const [root, id] = reference.split(".");
  switch (root) {
    case "trigger":
    case "env":
      return null;
    case "steps":
      return id === undefined ? null : stepProblem(at, paths.get(id));
    case "item":
    case "index":
      return at.split(".").length > 2 ? null : "noItem";
    case "error":
      return at.startsWith("onError.") ? null : "noError";
    default:
      return "name";
  }
}

/**
 * 値が引けない参照を探す。エンジンは引けない値を空として扱い、エラーにしない。
 * 並べ替え・削除・id の変更で参照が切れても定義としては正しいままなので、画面で知らせる
 */
export function brokenReferences(workflow: Workflow): BrokenReference[] {
  const steps = allSteps(workflow);
  const paths = new Map(
    steps.map(function ({ path, step }) {
      return [step.id, path];
    }),
  );
  return steps.flatMap(function ({ path, step }) {
    const references = new Set(ownStrings(step).flatMap(referencedPaths));
    return [...references].flatMap(function (reference) {
      const problem = problemOf(path, reference, paths);
      return problem === null ? [] : [{ path, reference, problem }];
    });
  });
}
