import type { RunResult } from "@tasuki/core/workflow/engine.ts";

/** 画面に出している実行 */
export type Shown = {
  run: RunResult;
  /** この画面で試したときの、始めた時点の定義。履歴から開いた実行には無いので、版で比べる */
  source?: string;
};

export type Current = {
  /** 編集中の定義と、最後に保存した（開いた）定義 */
  source: string;
  saved: string;
  /** 保存されている定義の版 */
  savedVersion: string | undefined;
  /** 編集中の定義の版。計算が終わるまでと、計算できない環境では無い */
  draftVersion: string | undefined;
};

/** 実行が、今の定義とは別の版で動いたか。どちらかの版が分からなければ、違うとは言わない */
export function isOtherVersion(run: RunResult, current: string | undefined): boolean {
  return (
    run.workflowVersion !== undefined && current !== undefined && run.workflowVersion !== current
  );
}

/**
 * 実行の結果を、編集中の定義の結果として見せてよいか。
 * 版が分からないときは、書き換えていなければ重ね（版を残していなかったころの実行）、書き換えていれば重ねない
 */
export function fitsCurrent({ run, source }: Shown, current: Current): boolean {
  if (source !== undefined) {
    return source === current.source;
  }
  if (current.source === current.saved) {
    return !isOtherVersion(run, current.savedVersion);
  }
  return run.workflowVersion !== undefined && run.workflowVersion === current.draftVersion;
}
