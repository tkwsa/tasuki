import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useState } from "react";
import type { BottomTab } from "./bottom-panel.tsx";
import { IDLE } from "./debug/live-run.ts";
import type { Pins } from "./debug/pins.ts";
import { useRunLive } from "./debug/use-run-live.ts";
import { useDraft } from "./draft.ts";
import { initialPayload, parsePayload } from "./payload.ts";
import { failureText } from "./result.ts";
import { useDerived } from "./use-derived.ts";
import { useRuns } from "./use-runs.ts";
import { useShownRun } from "./use-shown-run.ts";
import { firstTab, type WorkspaceProps } from "./workspace-props.ts";

/** 編集中の定義・テスト実行・グラフの状態をまとめて持つ。simulate ならテスト実行で外部を呼ばない */
export function useWorkspace(props: WorkspaceProps, simulate: boolean) {
  const { api, t, id, initialRun, onSaved } = props;
  const [draft, dispatch] = useDraft(props.source);
  // 定義についてサーバーが返したエラー。トリガー入力のエラーは定義の印に混ぜず payloadError に持つ
  const [serverErrors, setServerErrors] = useState<string[]>(props.initialErrors);
  const [payloadError, setPayloadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useShownRun(initialRun, props.version);
  const { runs, refresh: refreshRuns } = useRuns(api, id);
  const [tab, setTab] = useState<BottomTab>(firstTab(props));
  const [focus, setFocus] = useState<{ line: number; nonce: number } | null>(null);
  const [payload, setPayload] = useState(initialPayload(draft.lastValid));

  const { live, setLive, runLive, stop } = useRunLive(api);
  const derived = useDerived(t, draft, serverErrors, shown.onGraph, live, !props.readOnly);

  function edit(next: string): void {
    dispatch({ type: "edit", source: next });
    setServerErrors([]);
    setNotice(null);
  }

  function select(path: string): void {
    const line = derived.lines.get(path);
    if (line !== undefined) {
      setFocus({ line, nonce: Date.now() });
    }
  }

  function begin(): void {
    setBusy(true);
    setServerErrors([]);
    setNotice(null);
  }

  async function save(): Promise<void> {
    begin();
    const result = await api.save(id, draft.source);
    setBusy(false);
    if (!result.ok) {
      setServerErrors(failureText(result, t.requestFailed));
      return;
    }
    dispatch({ type: "saved", source: draft.source });
    shown.saved(result.value.version);
    setNotice(t.saved);
    onSaved(result.value.id);
  }

  /** pins のステップは動かさずにその出力を使い、until があればそこまでで止める。途中経過は live に流す */
  async function testRun(debug: { pins?: Pins; until?: string } = {}): Promise<void> {
    const input = parsePayload(payload);
    setPayloadError(input.ok ? null : t.payloadNotObject);
    if (!input.ok) {
      setTab("input");
      return;
    }
    begin();
    setTab("result");
    const { source } = draft;
    const result = await runLive({ id, source, payload: input.value, simulate, ...debug });
    setBusy(false);
    if (result?.ok === true) {
      shown.show(result.value, !props.readOnly);
    } else {
      // 途中まで流れた返答を、前の実行の結果と並べて出さない
      setLive(IDLE);
      setNotice(result === null ? t.stopped : null);
      setServerErrors(result === null ? [] : failureText(result, t.requestFailed));
    }
    await refreshRuns();
  }

  const view = { ...derived, shown, run: shown.run, draft, notice, busy, focus };
  /** 履歴から実行を開く。直前のテスト実行の途中経過は消す（別の実行の結果と混ぜない） */
  function openRun(next: RunResult): void {
    shown.show(next, false);
    setLive(IDLE);
    setTab("result");
  }

  const panel = { live, runs, tab, payload, payloadError, setTab, setPayload, openRun };
  return { ...view, ...panel, edit, setNotice, select, save, testRun, stop };
}
