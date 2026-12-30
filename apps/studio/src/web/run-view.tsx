import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { shortVersion } from "@tasuki/core/workflow/version.ts";
import { DefinitionVersion } from "./definition-version.tsx";
import { formatJson, formatTime } from "./format.ts";
import type { Messages } from "./messages.ts";
import { StepList } from "./step-result.tsx";

type RunViewProps = {
  t: Messages;
  run: RunResult;
  /** 今の定義の結果ではないときの理由。定義を書き換えたか、保存されている版が違うか */
  stale?: "edited" | "version" | null;
  /** 保存されている定義の版 */
  current?: string | undefined;
};

/** 1 回の実行の結果。onError を動かしたときはその結果も下に並べる */
export function RunView({ t, run, stale = null, current }: RunViewProps) {
  const { workflowVersion: version } = run;
  // 動かしていないので「この版で動いた」とは言わない。理由は下に出る
  const notRun = run.cause === "version-mismatch";
  return (
    <div className="run-view">
      <p className="run-meta">
        <span className={run.status}>{run.status}</span>
        <span className="badge">{t.runMode(run.mode)}</span>
        {run.simulated ? <span className="badge">{t.simulatedMark}</span> : null}
        <span className="badge">{run.source}</span>
        <span className="muted">{formatTime(t, run.startedAt)}</span>
        {version === undefined ? (
          <span className="muted">{t.versionUnknown}</span>
        ) : (
          <DefinitionVersion t={t} version={version} label={notRun ? t.queuedVersion : t.version} />
        )}
        {run.cause === undefined ? null : <span className="badge">{t.runCause[run.cause]}</span>}
        {run.stoppedBy === undefined ? null : (
          <span className="badge">{t.stoppedBy(run.stoppedBy)}</span>
        )}
      </p>
      {stale === null || notRun ? null : (
        <p className="other-version" role="status">
          {stale === "edited" || version === undefined || current === undefined
            ? t.editedSinceRun
            : t.otherVersion(shortVersion(version), shortVersion(current))}
        </p>
      )}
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
