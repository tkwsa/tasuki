import { useMemo } from "react";
import type { LiveRun } from "./debug/live-run.ts";
import { liveStatuses } from "./debug/live-statuses.ts";
import { toDiagnostics } from "./diagnostics.ts";
import type { Draft } from "./draft.ts";
import { buildGraph } from "./graph-model.ts";
import type { Messages } from "./messages.ts";
import { type NodeStatus, runStatuses } from "./run-status.ts";
import type { ShownRun } from "./use-shown-run.ts";
import { useWarnings } from "./use-warnings.ts";
import { yamlLines } from "./yaml-lines.ts";

const NO_STATUSES = new Map<string, NodeStatus>();

/** 編集中の定義から決まるもの（行の対応・エディタの印・グラフ・実行の状態） */
export function useDerived(
  t: Messages,
  draft: Draft,
  serverErrors: string[],
  { onGraph: run, liveFits }: ShownRun,
  live: LiveRun,
  editable: boolean,
) {
  const lines = useMemo(
    function findLines() {
      return yamlLines(draft.source);
    },
    [draft.source],
  );
  const errors = draft.parsed.ok ? serverErrors : draft.parsed.errors;
  const { warnings, marks } = useWarnings(t, draft.parsed.ok ? draft.parsed.workflow : null, lines);
  const diagnostics = useMemo(
    function mark() {
      return [...toDiagnostics(lines, errors), ...marks];
    },
    [lines, errors, marks],
  );
  const graph = useMemo(
    function layout() {
      // 書きかけで読めないあいだは、最後に正しかったグラフを編集できない形で出す
      const canEdit = editable && draft.parsed.ok;
      return draft.lastValid === null ? null : buildGraph(t, draft.lastValid, canEdit);
    },
    [t, draft.lastValid, draft.parsed.ok, editable],
  );
  // 実行の途中は流れてきた状態を、終わったら結果の状態を出す
  const { running: liveRunning, statuses: liveSteps } = live;
  const statuses = useMemo(
    function overlay() {
      if (draft.lastValid === null) {
        return NO_STATUSES;
      }
      if (liveRunning) {
        return liveFits ? liveStatuses(draft.lastValid, liveSteps) : NO_STATUSES;
      }
      return run === null ? NO_STATUSES : runStatuses(draft.lastValid, run);
    },
    // LLM の文字（live.texts）が届いても描き直さないよう、状態だけを見る
    [run, liveRunning, liveFits, liveSteps, draft.lastValid],
  );
  return { lines, errors, warnings, diagnostics, graph, statuses };
}
