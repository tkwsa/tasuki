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
import type { WorkspaceProps } from "./workspace-props.ts";

export type { WorkspaceProps };

/** 編集中の定義・テスト実行・グラフの状態をまとめて持つ。simulate ならテスト実行で外部を呼ばない */
export function useWorkspace(props: WorkspaceProps, simulate: boolean) {
  const { api, t, id, initialRun, onSaved } = props;
  const [draft, dispatch] = useDraft(props.source);
  // 定義についてサーバーが返したエラー。トリガー入力のエラーは定義の印に混ぜず payloadError に持つ
  const [serverErrors, setServerErrors] = useState<string[]>(props.initialErrors);
  const [payloadError, setPayloadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<RunResult | null>(initialRun);
  const { runs, refresh: refreshRuns } = useRuns(api, id);
  const [tab, setTab] = useState<BottomTab>(
    initialRun !== null ? "result" : props.canTest ? "input" : "runs",
  );
  const [focus, setFocus] = useState<{ line: number; nonce: number } | null>(null);
  const [payload, setPayload] = useState(initialPayload(draft.lastValid));

  const { live, setLive, runLive } = useRunLive(api);
  const derived = useDerived(t, draft, serverErrors, run, live, !props.readOnly);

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
    const request = { id, source: draft.source, payload: input.value, simulate, ...debug };
    const result = await runLive(request);
    setBusy(false);
    if (!result.ok) {
      setServerErrors(failureText(result, t.requestFailed));
      // 途中まで流れた返答を、前の実行の結果と並べて出さない
      setLive(IDLE);
      return;
    }
    setRun(result.value);
    await refreshRuns();
  }

  const view = { ...derived, draft, notice, busy, focus };
  /** 履歴から実行を開く。直前のテスト実行の途中経過は消す（別の実行の結果と混ぜない） */
  function openRun(next: RunResult): void {
    setRun(next);
    setLive(IDLE);
    setTab("result");
  }

  const panel = { run, live, runs, tab, payload, payloadError, setTab, setPayload, openRun };
  return { ...view, ...panel, edit, select, save, testRun };
}
