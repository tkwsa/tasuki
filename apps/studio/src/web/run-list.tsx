import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { formatTime } from "./format.ts";
import type { Messages } from "./messages.ts";
import { isOtherVersion } from "./use-shown-run.ts";

type RunListProps = {
  t: Messages;
  /** null なら読めなかった（まだ無いのとは分ける） */
  runs: RunResult[] | null;
  /** 今の定義の版。別の版の実行に印を付ける（いろいろなワークフローを並べるときは無い） */
  version?: string | undefined;
  selected: string | undefined;
  /** テスト実行の途中は、その経過を隠さないよう開かせない */
  disabled?: boolean;
  onSelect: (run: RunResult) => void;
};

/** 実行の一覧。押すと結果を開く */
export function RunList({ t, runs, version, selected, disabled, onSelect }: RunListProps) {
  if (runs === null) {
    return <p className="failed">{t.loadFailed}</p>;
  }
  if (runs.length === 0) {
    return <p className="muted">{t.noRuns}</p>;
  }
  return (
    <ul className="run-list">
      {runs.map(function renderRun(run) {
        return (
          <li key={run.id}>
            <button
              type="button"
              disabled={disabled}
              aria-current={run.id === selected}
              onClick={function openRun() {
                onSelect(run);
              }}
            >
              <span className="status-dot" data-status={run.status} />
              <span>{formatTime(t, run.startedAt)}</span>
              <span>{run.workflowName}</span>
              <span className="muted">
                {run.mode} / {run.source}
                {isOtherVersion(run, version) ? ` / ${t.otherVersionMark}` : null}
                {run.simulated ? ` / ${t.simulatedMark}` : null}
                {run.cause === undefined ? null : ` / ${t.runCause[run.cause]}`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
