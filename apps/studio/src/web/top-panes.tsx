import type { RefObject } from "react";
import {
  Group,
  type GroupImperativeHandle,
  Panel,
  type PanelImperativeHandle,
  Separator,
} from "react-resizable-panels";
import { CloseInspector } from "./close-inspector.tsx";
import type { DebugProps } from "./debug-section.tsx";
import type { EditorCommands } from "./editor-actions.ts";
import { GraphView } from "./graph-view.tsx";
import { Inspector } from "./inspector.tsx";
import type { Messages } from "./messages.ts";
import type { GuiEdit } from "./use-gui-edit.ts";
import type { useWorkspace } from "./use-workspace.ts";
import { YamlEditor } from "./yaml-editor.tsx";

type Panels = Record<"editor" | "graph" | "inspector", RefObject<PanelImperativeHandle | null>>;

type Props = {
  t: Messages;
  fitKey: string;
  readOnly: boolean;
  ws: ReturnType<typeof useWorkspace>;
  gui: GuiEdit;
  variables: string[];
  commands: RefObject<EditorCommands | null>;
  group: RefObject<GroupImperativeHandle | null>;
  panels: Panels;
  /** 狭い画面では縦に積む */
  narrow: boolean;
  onSelect: (path: string) => void;
  /** null ならテスト実行の操作を出さない */
  debug: DebugProps | null;
};

/** 上の段。左から YAML エディタ・グラフ・選んだステップの設定 */
export function TopPanes({
  t,
  fitKey,
  readOnly,
  ws,
  gui,
  variables,
  commands,
  group,
  panels,
  narrow,
  onSelect,
  debug,
}: Props) {
  const stale = !ws.draft.parsed.ok && ws.graph !== null;
  // 狭い画面はグラフだけで始める。後から畳むと、グラフが畳む前の大きさに合わせて切れる
  const startSize = narrow
    ? { editor: "0%", inspector: "0%" }
    : { editor: "38%", inspector: "24%" };
  return (
    <Group groupRef={group} orientation={narrow ? "vertical" : "horizontal"}>
      <Panel
        id="editor"
        panelRef={panels.editor}
        defaultSize={startSize.editor}
        minSize="15%"
        collapsible
        className="pane"
      >
        <h2 className="pane-title">{t.definition}</h2>
        <YamlEditor
          value={ws.draft.source}
          onChange={ws.edit}
          readOnly={readOnly}
          diagnostics={ws.diagnostics}
          focus={ws.focus}
          commands={commands}
        />
        {ws.errors.length === 0 ? null : (
          <ul className="error-list">
            {ws.errors.map(function renderError(error) {
              return <li key={error}>{error}</li>;
            })}
          </ul>
        )}
      </Panel>
      <Separator className="separator" />
      <Panel id="graph" panelRef={panels.graph} minSize="20%" collapsible className="pane">
        <h2 className="pane-title">
          {t.graph}
          {stale ? <span className="stale">{t.staleGraph}</span> : null}
        </h2>
        {ws.graph === null ? null : (
          <GraphView
            graph={ws.graph}
            statuses={ws.statuses}
            selected={gui.selected}
            onSelect={onSelect}
            editable={gui.enabled}
            pinned={debug?.pins.pins ?? {}}
            onInsert={function insert(at) {
              gui.insert(at.seq, at.index, "template");
            }}
            onMove={gui.move}
            fitKey={fitKey}
          />
        )}
      </Panel>
      <Separator className="separator" />
      <Panel
        id="inspector"
        panelRef={panels.inspector}
        defaultSize={startSize.inspector}
        minSize="15%"
        collapsible
        className="pane"
      >
        {narrow ? <CloseInspector t={t} gui={gui} /> : null}
        <Inspector t={t} source={ws.draft.source} gui={gui} variables={variables} debug={debug} />
      </Panel>
    </Group>
  );
}
