import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { formatJson, formatTime } from "./format.ts";
import type { Messages } from "./messages.ts";
import { StepList } from "./step-result.tsx";

/** 1 回の実行の結果。onError を動かしたときはその結果も下に並べる */
export function RunView({ t, run }: { t: Messages; run: RunResult }) {
  return (
    <div className="run-view">
      <p className="run-meta">
        <span className={run.status}>{run.status}</span>
        <span className="badge">{t.runMode(run.mode)}</span>
        {run.simulated ? <span className="badge">{t.simulatedMark}</span> : null}
        <span className="badge">{run.source}</span>
        <span className="muted">{formatTime(t, run.startedAt)}</span>
        {run.cause === undefined ? null : <span className="badge">{t.runCause[run.cause]}</span>}
        {run.stoppedBy === undefined ? null : (
          <span className="badge">{t.stoppedBy(run.stoppedBy)}</span>
        )}
      </p>
      {run.cause === undefined || run.steps.length > 0 ? null : (
        // 動いたステップが無いので、理由をここに出す
        <p className="failed">{run.error?.message}</p>
      )}
      <details>
        <summary>{t.triggerInput}</summary>
        <pre>{formatJson(run.trigger)}</pre>
      </details>
      <StepList t={t} steps={run.steps} />
      {run.onError === undefined ? null : (
        <>
          <h3>{t.onError}</h3>
          <StepList t={t} steps={run.onError} />
        </>
      )}
    </div>
  );
}

type RunListProps = {
  t: Messages;
  /** null なら読めなかった（まだ無いのとは分ける） */
  runs: RunResult[] | null;
  selected: string | undefined;
  onSelect: (run: RunResult) => void;
};

/** 実行の一覧。押すと結果を開く */
export function RunList({ t, runs, selected, onSelect }: RunListProps) {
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
