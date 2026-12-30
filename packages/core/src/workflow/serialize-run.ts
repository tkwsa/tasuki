import type { RunResult, StepResult } from "./engine.ts";

function withoutData(steps: StepResult[]): StepResult[] {
  return steps.map(function ({ input: _i, output: _o, iterations: _it, calls: _c, ...rest }) {
    return rest;
  });
}

/** 履歴の 1 件を文字列にする。maxBytes に収まらないほど大きい実行は、入力と出力を落として成功・失敗と理由だけ残す */
export function serializeRun(run: RunResult, maxBytes: number): string {
  const json = JSON.stringify(run);
  if (new TextEncoder().encode(json).length <= maxBytes) {
    return json;
  }
  console.warn(`[run] ${run.workflowId} の結果が大きいので、入力と出力を落として残す`);
  const slim: RunResult = { ...run, trigger: {}, steps: withoutData(run.steps) };
  if (run.onError !== undefined) {
    slim.onError = withoutData(run.onError);
  }
  return JSON.stringify(slim);
}
