import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import type { LiveRun } from "./debug/live-run.ts";
import { LiveView } from "./live-view.tsx";
import type { Messages } from "./messages.ts";
import { RunList } from "./run-list.tsx";
import { RunView } from "./run-view.tsx";
import { useNarrow } from "./use-narrow.ts";
import type { ShownRun } from "./use-shown-run.ts";

export type BottomTab = "input" | "result" | "runs";

type Props = {
  t: Messages;
  canTest: boolean;
  tab: BottomTab;
  onTab: (tab: BottomTab) => void;
  payload: string;
  /** トリガー入力が読めないときの文 */
  payloadError: string | null;
  onPayload: (payload: string) => void;
  note: string;
  shown: ShownRun;
  live: LiveRun;
  runs: RunResult[] | null;
  onOpenRun: (run: RunResult) => void;
};

/** 下のペイン。テスト用の入力・実行結果・実行の一覧を切り替える */
export function BottomPanel(props: Props) {
  const { t, tab } = props;
  const narrow = useNarrow();
  const { run, version, stale, liveFits } = props.shown;
  const labels: Partial<Record<BottomTab, string>> = {
    ...(props.canTest ? { input: narrow ? t.testInputShort : t.testInput } : {}),
    result: t.testResult,
    runs: t.recentRuns,
  };
  return (
    <section className="bottom-panel">
      <div role="tablist" className="tabs">
        {(Object.keys(labels) as BottomTab[]).map(function renderTab(key) {
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={function selectTab() {
                props.onTab(key);
              }}
            >
              {labels[key]}
            </button>
          );
        })}
      </div>
      <div className="tab-body">
        {tab === "input" ? (
          <div className="test-input">
            <textarea
              spellCheck={false}
              aria-label={t.testInput}
              value={props.payload}
              onChange={function editPayload(event) {
                props.onPayload(event.target.value);
              }}
            />
            {props.payloadError === null ? null : <p className="failed">{props.payloadError}</p>}
            <p className="muted">{props.note}</p>
          </div>
        ) : null}
        {tab === "result" ? (
          <>
            {props.live.running && !liveFits ? (
              <p className="other-version" role="status">
                {t.editedWhileRunning}
              </p>
            ) : null}
            <LiveView t={t} live={props.live} run={run} />
            {props.live.running ? null : run === null ? (
              <p className="muted">{props.canTest ? t.tryRun : t.noRuns}</p>
            ) : (
              <RunView t={t} run={run} stale={stale} current={version} />
            )}
          </>
        ) : null}
        {tab === "runs" ? (
          <RunList
            t={t}
            runs={props.runs}
            version={version}
            selected={run?.id}
            disabled={props.live.running}
            onSelect={props.onOpenRun}
          />
        ) : null}
      </div>
    </section>
  );
}
