import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useState } from "react";

/** 実行が、今の定義とは別の版で動いたか。どちらかの版が分からなければ、違うとは言わない */
export function isOtherVersion(run: RunResult, current: string | undefined): boolean {
  return (
    run.workflowVersion !== undefined && current !== undefined && run.workflowVersion !== current
  );
}

/** 結果を出している実行と、保存されている定義の版 */
export type Shown = {
  run: RunResult | null;
  /** 画面で編集中の定義で動かした実行。保存されている版と違っていて当たり前なので、比べない */
  fromDraft: boolean;
  version: string | undefined;
};

/** 出している実行が、今の定義とは別の版で動いたか */
export function showsOtherVersion({ run, fromDraft, version }: Shown): boolean {
  return run !== null && !fromDraft && isOtherVersion(run, version);
}

/** 保存したあと。試してから書き換えて保存することもあるので、試した実行も保存した版と比べる */
export function afterSave(shown: Shown, version: string | undefined): Shown {
  return { ...shown, fromDraft: false, version };
}

/** 別の版の実行は、今のグラフに重ねない */
export function useShownRun(initialRun: RunResult | null, version: string | undefined) {
  const [shown, setShown] = useState<Shown>({ run: initialRun, fromDraft: false, version });
  const otherVersion = showsOtherVersion(shown);
  return {
    run: shown.run,
    /** グラフに重ねてよい実行 */
    onGraph: otherVersion ? null : shown.run,
    version: shown.version,
    otherVersion,
    saved(next: string | undefined): void {
      setShown(function save(current) {
        return afterSave(current, next);
      });
    },
    /** 読み取り専用のテスト実行は、サーバーに保存されている定義で動くので fromDraft にしない */
    show(run: RunResult, fromDraft: boolean): void {
      setShown(function open(current) {
        return { ...current, run, fromDraft };
      });
    },
  };
}

export type ShownRun = ReturnType<typeof useShownRun>;
