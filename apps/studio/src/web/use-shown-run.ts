import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useState } from "react";

/** 実行が、今の定義とは別の版で動いたか。どちらかの版が分からなければ、違うとは言わない */
export function isOtherVersion(run: RunResult, current: string | undefined): boolean {
  return (
    run.workflowVersion !== undefined && current !== undefined && run.workflowVersion !== current
  );
}

/**
 * 結果を出している実行と、保存されている定義の版。別の版の実行は、今のグラフに重ねない。
 * この画面で試した実行は保存前の定義で動くので、保存されている版と違ってもそのまま重ねる
 */
export function useShownRun(initialRun: RunResult | null, initialVersion: string | undefined) {
  const [shown, setShown] = useState({ run: initialRun, ranHere: false });
  const [version, setVersion] = useState(initialVersion);
  const { run, ranHere } = shown;
  const otherVersion = run !== null && !ranHere && isOtherVersion(run, version);
  return {
    run,
    /** グラフに重ねてよい実行 */
    onGraph: otherVersion ? null : run,
    version,
    setVersion,
    show(next: RunResult, from: "test" | "history"): void {
      setShown({ run: next, ranHere: from === "test" });
    },
    otherVersion,
  };
}

export type ShownRun = ReturnType<typeof useShownRun>;
