import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useState } from "react";
import type { Draft } from "./draft.ts";
import { fitsCurrent, openedRun, type Shown } from "./run-fit.ts";
import { useDraftVersion } from "./use-draft-version.ts";
import type { WorkspaceProps } from "./workspace-props.ts";

/** 出している実行。今の定義で動いたものでなければ、グラフに重ねない */
export function useShownRun(
  { initialRun, version: initialVersion, readOnly }: WorkspaceProps,
  { source, saved }: Draft,
) {
  const [shown, setShown] = useState<Shown | null>(
    initialRun === null ? null : openedRun(initialRun, saved),
  );
  const [savedVersion, setSavedVersion] = useState(initialVersion);
  // 動いているテスト実行を始めた時点の定義。サーバーの定義で動かす読み取り専用では undefined
  const [testing, setTesting] = useState<string | undefined>(undefined);
  const edited = source !== saved;
  const versionKnown = !edited && savedVersion !== undefined;
  const needsVersion = shown !== null && shown.source === undefined && !versionKnown;
  const draftVersion = useDraftVersion(source, needsVersion);
  const fits = shown !== null && fitsCurrent(shown, { source, saved, savedVersion, draftVersion });
  return {
    run: shown?.run ?? null,
    /** グラフに重ねてよい実行 */
    onGraph: fits ? shown.run : null,
    /** 今の定義の結果ではないとき、書き換えたから（edited）か、保存されている版が違うから（version）か */
    stale:
      shown === null || fits ? null : edited || shown.source !== undefined ? "edited" : "version",
    version: savedVersion,
    /** テスト実行の途中経過を、グラフに重ねてよいか */
    liveFits: testing === undefined || testing === source,
    setSavedVersion,
    /** 履歴の実行を出す */
    show(run: RunResult): void {
      setShown(openedRun(run, saved));
    },
    /** 今の定義でテスト実行を始めた。読み取り専用では、画面の定義ではなく保存されている定義で動く */
    started(): void {
      setTesting(readOnly ? undefined : source);
    },
    /** ranSource で始めたテスト実行が終わった */
    finished(run: RunResult, ranSource: string): void {
      setShown(readOnly ? { run } : { run, source: ranSource });
    },
  } as const;
}

export type ShownRun = ReturnType<typeof useShownRun>;
