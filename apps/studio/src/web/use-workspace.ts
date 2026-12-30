import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useState } from "react";
import { IDLE } from "./debug/live-run.ts";
import type { Pins } from "./debug/pins.ts";
import { useRunLive } from "./debug/use-run-live.ts";
import { useDraft } from "./draft.ts";
import { initialPayload, parsePayload } from "./payload.ts";
import { failureText } from "./result.ts";
import { useDerived } from "./use-derived.ts";
import { useLineFocus } from "./use-line-focus.ts";
import { useRuns } from "./use-runs.ts";
import { useServerErrors } from "./use-server-errors.ts";
import { useShownRun } from "./use-shown-run.ts";
import { firstTab, type WorkspaceProps } from "./workspace-props.ts";

/** 編集中の定義・テスト実行・グラフの状態をまとめて持つ。simulate ならテスト実行で外部を呼ばない */
export function useWorkspace(props: WorkspaceProps, simulate: boolean) {
  const { api, t, id, onSaved } = props;
  const [draft, dispatch] = useDraft(props.source);
  // 定義についてサーバーが返したエラー。トリガー入力のエラーは定義の印に混ぜず payloadError に持つ
  const server = useServerErrors(draft.source, props.initialErrors);
  const [payloadError, setPayloadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useShownRun(props, draft);
  const { runs, refresh: refreshRuns } = useRuns(api, id);
  const [tab, setTab] = useState(firstTab(props));
  const { focus, focusLine } = useLineFocus();
  const [payload, setPayload] = useState(initialPayload(draft.lastValid));

  const { live, setLive, runLive, stop } = useRunLive(api);
  const derived = useDerived(t, draft, server.errors, shown, live, !props.readOnly);

  function edit(next: string): void {
    dispatch({ type: "edit", source: next });
    server.clear();
    setNotice(null);
  }

  function select(path: string): void {
    focusLine(derived.lines.get(path));
  }

  function begin(): void {
    setBusy(true);
    server.clear();
    setNotice(null);
  }

  async function save(): Promise<void> {
    begin();
    const result = await api.save(id, draft.source);
    setBusy(false);
    if (!result.ok) {
      server.fail(draft.source, failureText(result, t.requestFailed));
      return;
    }
    dispatch({ type: "saved", source: draft.source });
    shown.setSavedVersion(result.value.version);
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
    shown.started();
    const result = await runLive({ id, source, payload: input.value, simulate, ...debug });
    setBusy(false);
    if (result?.ok === true) {
      shown.finished(result.value, source);
    } else {
      // 途中まで流れた返答を、前の実行の結果と並べて出さない
      setLive(IDLE);
      setNotice(result === null ? t.stopped : null);
      server.fail(source, result === null ? [] : failureText(result, t.requestFailed));
    }
    await refreshRuns();
  }

  const failedBefore = server.outdated === undefined ? null : t.failedBeforeEdit(server.outdated);
  const view = { ...derived, shown, run: shown.run, draft, notice: notice ?? failedBefore, busy };
  /** 履歴から実行を開く。直前の途中経過は消す（別の実行の結果と混ぜない） */
  function openRun(next: RunResult): void {
    shown.show(next);
    setLive(IDLE);
    setTab("result");
  }

  const panel = { focus, live, runs, tab, payload, payloadError, setTab, setPayload, openRun };
  return { ...view, ...panel, edit, setNotice, select, save, testRun, stop };
}
