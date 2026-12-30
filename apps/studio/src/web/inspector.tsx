import type { StepType } from "@tasuki/core/workflow/schema.ts";
import { type ReactNode, useMemo } from "react";
import { ConditionInput } from "./condition-input.tsx";
import { type DebugProps, DebugSection } from "./debug-section.tsx";
import { toText } from "./edit/field-value.ts";
import { type FieldSpec, STEP_FIELDS } from "./edit/step-catalog.ts";
import { rawStep } from "./edit/yaml-fields.ts";
import { FieldInput } from "./field-input.tsx";
import { InspectorActions } from "./inspector-actions.tsx";
import type { Messages } from "./messages.ts";
import type { GuiEdit } from "./use-gui-edit.ts";

const ID: FieldSpec = { key: "id", kind: "text", required: true };
const CONDITION: FieldSpec = { key: "if", kind: "condition" };

type Props = {
  t: Messages;
  source: string;
  gui: GuiEdit;
  variables: string[];
  debug: DebugProps | null;
  /** 選んだステップで引けない値の説明 */
  warnings: string[];
  /** フォームの下に出す、選んだステップの実行結果 */
  outcome: ReactNode;
};

/** 選んだステップの設定。項目を変えると YAML を書き換える */
export function Inspector(props: Props) {
  const { t, source, gui, variables, debug, warnings } = props;
  const path = gui.selected;
  // 打つたびに描き直すので、YAML を読み直すのは文書か選んだステップが変わったときだけにする
  const raw = useMemo(
    function readStep() {
      return path === null ? null : rawStep(source, path);
    },
    [source, path],
  );
  if (
    path === null ||
    raw === null ||
    typeof raw.type !== "string" ||
    !Object.hasOwn(STEP_FIELDS, raw.type)
  ) {
    // 選んだまま YAML が読めなくなったときは、選び直すのではなく直してもらう
    const text = path !== null && gui.broken ? t.fixToEdit : t.pickStep;
    return <p className="muted inspector-empty">{text}</p>;
  }
  const type = raw.type as StepType;
  const disabled = !gui.enabled;

  function field(spec: FieldSpec) {
    const value = raw?.[spec.key];
    const isCondition = spec.kind === "condition";
    const Input = isCondition ? ConditionInput : FieldInput;
    // 条件は中の欄がそれぞれ値に合わせて作り直すので、全体は作り直さない（フォーカスが消える）
    const shown = isCondition ? "" : toText(spec.kind, value);
    return (
      <div key={spec.key} className="inspector-field">
        <span>{spec.key}</span>
        <Input
          key={`${path}:${spec.key}:${shown}`}
          t={t}
          spec={spec}
          value={value}
          variables={variables}
          disabled={disabled}
          onCommit={function commit(next) {
            if (path !== null) {
              gui.setField(path, spec.key, next);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="inspector">
      {gui.broken ? <p className="stale-note">{t.fixToEdit}</p> : null}
      <InspectorActions t={t} path={path} type={type} gui={gui} />
      {warnings.map(function renderWarning(warning) {
        return (
          <p key={warning} className="stale-note">
            {warning}
          </p>
        );
      })}
      {field(ID)}
      {STEP_FIELDS[type].map(field)}
      {field(CONDITION)}
      {debug !== null && typeof raw.id === "string" ? (
        <DebugSection t={t} path={path} stepId={raw.id} {...debug} />
      ) : null}
      {props.outcome}
    </div>
  );
}
