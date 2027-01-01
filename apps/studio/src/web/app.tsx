import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import mark from "../../assets/mark.svg";
import type { StudioApi, StudioState, WorkflowSummary } from "./api-client.ts";
import { Home } from "./home.tsx";
import { MESSAGES } from "./messages.ts";
import { OpenWorkflow } from "./open-workflow.tsx";
import { navigate, useRoute } from "./route.ts";
import { useDocumentLanguage } from "./use-document-language.ts";
import { useNarrow } from "./use-narrow.ts";
import { WorkflowList } from "./workflow-list.tsx";

type Props = {
  api: StudioApi;
  /** 一番上に出す帯（デモの説明など） */
  banner?: ReactNode;
};

/** Studio 全体。左に一覧、右に開いたワークフロー（無ければ直近の実行） */
export function App({ api, banner }: Props) {
  const route = useRoute();
  const narrow = useNarrow();
  const [state, setState] = useState<StudioState | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [active, setActive] = useState<string | null>(null);

  const refresh = useCallback(
    async function refresh(): Promise<void> {
      const [nextState, list] = await Promise.all([api.state(), api.workflows()]);
      if (nextState.ok) {
        setState(nextState.value);
      }
      setWorkflows(list.ok ? list.value : []);
    },
    [api],
  );
  useEffect(
    function loadOnce() {
      void refresh();
    },
    [refresh],
  );
  useDocumentLanguage(state?.locale);

  if (state === null) {
    return null;
  }
  const t = MESSAGES[state.locale];
  const note = state.testRunNote ?? (state.readOnly ? t.testRunNoteReadOnly : t.testRunNote);
  const atHome = route.kind === "home" || (route.kind === "new" && state.readOnly);
  const hint = state.readOnly ? t.pickWorkflowOnly : t.pickWorkflow;
  const list = (
    <WorkflowList
      t={t}
      state={state}
      workflows={workflows}
      active={route.kind === "home" ? null : active}
      route={route}
    />
  );
  return (
    <div className={narrow ? "studio narrow" : "studio"}>
      {banner}
      <header className="studio-bar">
        <a className="logo" href="#/">
          <img src={mark} alt="" />
          tasuki
        </a>
        {narrow && !atHome ? (
          <a className="button" href="#/">
            ← {t.backToList}
          </a>
        ) : null}
        {state.slackConnected === null ? null : (
          <span className="muted">{t.slackStatus(state.slackConnected)}</span>
        )}
      </header>
      <Group orientation="horizontal" className="studio-body">
        {narrow ? null : (
          <>
            <Panel
              id="sidebar"
              defaultSize="18%"
              minSize="12%"
              collapsible
              className="pane sidebar"
            >
              {list}
            </Panel>
            <Separator className="separator" />
          </>
        )}
        {/* 幅が変わっても編集中の内容を失わないよう、中央のペインは作り直さない */}
        <Panel id="main" minSize="40%">
          {atHome ? (
            <>
              {narrow ? list : null}
              <Home api={api} t={t} hint={narrow ? null : hint} />
            </>
          ) : (
            <OpenWorkflow
              api={api}
              t={t}
              route={route}
              readOnly={state.readOnly}
              canTest={state.canTest}
              externalCalls={state.externalCalls}
              testRunNote={note}
              onOpened={setActive}
              onSaved={function saved(id) {
                void refresh();
                if (route.kind === "new") {
                  navigate({ kind: "workflow", id });
                }
              }}
            />
          )}
        </Panel>
      </Group>
    </div>
  );
}
