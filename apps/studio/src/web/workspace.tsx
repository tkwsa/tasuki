import { useMemo, useRef } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { BottomPanel } from "./bottom-panel.tsx";
import { llmCost } from "./debug/llm-cost.ts";
import { variablesAt } from "./edit/variables.ts";
import type { EditorCommands } from "./editor-actions.ts";
import { TestModeSelect } from "./test-mode-select.tsx";
import { TopPanes } from "./top-panes.tsx";
import { useGuiEdit } from "./use-gui-edit.ts";
import { useNarrow } from "./use-narrow.ts";
import { usePins } from "./use-pins.ts";
import { useTestMode } from "./use-test-mode.ts";
import { useViewMode } from "./use-view-mode.ts";
import { useWorkspace, type WorkspaceProps } from "./use-workspace.ts";
import { WorkspaceBar } from "./workspace-bar.tsx";

type Props = WorkspaceProps & { testRunNote: string };

/** 1 本のワークフローを開いた画面。上に YAML・グラフ・設定、下にテスト入力と実行結果 */
export function Workspace(props: Props) {
  const { t, id, readOnly, canTest } = props;
  const testMode = useTestMode(props.externalCalls);
  const ws = useWorkspace(props, testMode.simulate);
  const workflow = ws.draft.parsed.ok ? ws.draft.parsed.workflow : null;
  const gui = useGuiEdit({ source: ws.draft.source, workflow, readOnly, edit: ws.edit });
  const narrow = useNarrow();
  const view = useViewMode(narrow, gui.selected);
  const commands = useRef<EditorCommands | null>(null);
  const pins = usePins(id);
  // 実際に呼ぶときは、模擬の実行の出力を前のステップの出力として使わない
  const usable = ws.run?.simulated && !testMode.simulate ? null : ws.run;
  const debug = { workflow, run: usable, pins, busy: ws.busy, onRun: ws.testRun };
  const variables = useMemo(
    function listVariables() {
      const base = ws.draft.lastValid;
      return gui.selected === null || base === null ? [] : variablesAt(base, gui.selected, ws.run);
    },
    [gui.selected, ws.draft.lastValid, ws.run],
  );
  return (
    <div className="workspace">
      <WorkspaceBar
        t={t}
        title={id === null ? t.newWorkflow : `${id}.yaml`}
        errors={ws.errors}
        dirty={ws.draft.source !== ws.draft.saved}
        notice={ws.notice}
        busy={ws.busy}
        readOnly={readOnly}
        canTest={canTest}
        testMode={
          <TestModeSelect
            t={t}
            mode={testMode}
            cost={llmCost(workflow, pins.pins)}
            busy={ws.busy}
          />
        }
        isNew={id === null}
        mode={view.mode}
        modes={view.modes}
        onMode={view.setMode}
        commands={commands}
        onSave={ws.save}
        onTestRun={function testRun() {
          ws.testRun({ pins: pins.pins });
        }}
      />
      <Group orientation="vertical" className="workspace-body">
        <Panel defaultSize={narrow ? "45%" : "66%"} minSize="20%">
          <TopPanes
            t={t}
            fitKey={id ?? "new"}
            readOnly={readOnly}
            ws={ws}
            gui={gui}
            variables={variables}
            commands={commands}
            group={view.group}
            narrow={narrow}
            debug={canTest ? debug : null}
            onSelect={function select(path) {
              gui.select(path);
              // グラフだけを見ているときは、隠れたエディタへカーソルを奪わない
              if (view.mode !== "visual") {
                ws.select(path);
              }
            }}
          />
        </Panel>
        <Separator className="separator" />
        <Panel minSize="10%" collapsible className="pane">
          <BottomPanel
            t={t}
            canTest={canTest}
            tab={ws.tab}
            onTab={ws.setTab}
            payload={ws.payload}
            payloadError={ws.payloadError}
            onPayload={ws.setPayload}
            note={testMode.simulate ? t.simulateNote : props.testRunNote}
            run={ws.run}
            live={ws.live}
            runs={ws.runs}
            onOpenRun={ws.openRun}
          />
        </Panel>
      </Group>
    </div>
  );
}
