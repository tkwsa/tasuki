import type { ReactNode, RefObject } from "react";
import { DefinitionVersion } from "./definition-version.tsx";
import type { EditorCommands } from "./editor-actions.ts";
import type { Messages } from "./messages.ts";
import { TestRunButton } from "./test-run-button.tsx";
import { UndoButtons } from "./undo-buttons.tsx";
import type { ViewMode } from "./use-view-mode.ts";
import type { Warnings } from "./use-warnings.ts";
import { WarningChip } from "./warning-chip.tsx";

type Props = {
  t: Messages;
  title: string;
  /** 保存されている定義の版 */
  version: string | undefined;
  errors: string[];
  dirty: boolean;
  notice: string | null;
  busy: boolean;
  /** テスト実行の途中 */
  running: boolean;
  /** 定義が読めない */
  broken: boolean;
  warnings: Warnings;
  onSelect: (path: string) => void;
  readOnly: boolean;
  canTest: boolean;
  /** テスト実行のしかたの切り替え */
  testMode: ReactNode;
  isNew: boolean;
  mode: ViewMode;
  modes: ViewMode[];
  onMode: (mode: ViewMode) => void;
  commands: RefObject<EditorCommands | null>;
  onSave: () => void;
  onTestRun: () => void;
  onStop: () => void;
};

/** 開いている定義の名前・状態と、保存・テスト実行のボタン */
export function WorkspaceBar(props: Props) {
  const { t, errors } = props;
  const valid = errors.length === 0;
  return (
    <header className="workspace-bar">
      <h1 className="workspace-title">{props.title}</h1>
      <span className={valid ? "chip ok" : "chip error"} role="status">
        {valid ? t.valid : `${t.invalidDefinition} (${errors.length})`}
      </span>
      {props.version === undefined ? null : <DefinitionVersion t={t} version={props.version} />}
      <WarningChip t={t} warnings={props.warnings} onSelect={props.onSelect} />
      {props.dirty ? <span className="chip">{t.unsaved}</span> : null}
      {props.notice === null ? null : <span className="chip ok">{props.notice}</span>}
      {props.readOnly ? (
        <span className="muted read-only">{props.canTest ? t.readOnlyNote : t.viewOnlyNote}</span>
      ) : null}
      <div className="workspace-actions">
        <fieldset className="view-modes">
          {props.modes.map(function renderMode(mode) {
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={props.mode === mode}
                onClick={function choose() {
                  props.onMode(mode);
                }}
              >
                {t.viewModes[mode]}
              </button>
            );
          })}
        </fieldset>
        {props.readOnly ? null : <UndoButtons t={t} commands={props.commands} />}
        {props.readOnly ? null : (
          <button
            type="button"
            disabled={props.busy}
            onClick={function save() {
              props.onSave();
            }}
          >
            {props.isNew ? t.create : t.save}
          </button>
        )}
        {props.canTest ? props.testMode : null}
        {props.canTest ? (
          <TestRunButton
            t={t}
            busy={props.busy}
            running={props.running}
            broken={props.broken}
            disabled={props.readOnly && props.isNew}
            onRun={props.onTestRun}
            onStop={props.onStop}
          />
        ) : null}
      </div>
    </header>
  );
}
