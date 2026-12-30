import { useRef, useState } from "react";
import { fromText, toText } from "./edit/field-value.ts";
import type { FieldSpec } from "./edit/step-catalog.ts";
import type { Messages } from "./messages.ts";
import { SelectInput } from "./select-input.tsx";
import { VariableMenu } from "./variable-menu.tsx";

type Props = {
  t: Messages;
  spec: FieldSpec;
  value: unknown;
  variables: string[];
  disabled: boolean;
  onCommit: (value: unknown) => void;
};

function invalidText(t: Messages, kind: FieldSpec["kind"]): string {
  return kind === "number"
    ? t.invalidNumber
    : kind === "pattern"
      ? t.invalidPattern
      : t.invalidJson;
}

/**
 * ステップの項目 1 つ。打っているあいだは手元に持ち、離れたとき（1 行の項目は Enter でも）に YAML へ書く
 * （1 文字ごとに YAML を書き換えないように）。真偽と選択は選んだときにすぐ書く
 */
export function FieldInput({ t, spec, value, variables, disabled, onCommit }: Props) {
  const [text, setText] = useState(toText(spec.kind, value));
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  function commit(next: string): void {
    const parsed = fromText(spec, next);
    setInvalid(!parsed.ok);
    if (parsed.ok && next !== toText(spec.kind, value)) {
      onCommit(parsed.value);
    }
  }

  if (spec.kind === "boolean") {
    return (
      <input
        type="checkbox"
        aria-label={spec.key}
        checked={value === true}
        disabled={disabled}
        onChange={function toggle(event) {
          onCommit(event.target.checked ? true : undefined);
        }}
      />
    );
  }
  if (spec.kind === "select") {
    return <SelectInput spec={spec} value={value} disabled={disabled} onCommit={onCommit} />;
  }
  // 条件がここに来るのは、フォームで表せない形のとき
  const isJson = spec.kind === "json" || spec.kind === "condition";
  const multiline = spec.kind === "multiline" || isJson;
  const shared = {
    ref: input,
    value: text,
    disabled,
    spellCheck: false,
    "aria-label": spec.key,
    "aria-invalid": invalid,
    onChange(event: { target: { value: string } }) {
      setText(event.target.value);
    },
    onBlur() {
      commit(text);
    },
  };
  function commitOnEnter(event: { key: string }) {
    if (event.key === "Enter") {
      commit(text);
    }
  }
  return (
    <div className="field-input">
      {multiline ? (
        <textarea rows={isJson ? 4 : 3} {...shared} />
      ) : (
        <input {...shared} onKeyDown={commitOnEnter} />
      )}
      {invalid ? <span className="failed">{invalidText(t, spec.kind)}</span> : null}
      {isJson ? <span className="muted">{t.jsonHint}</span> : null}
      {variables.length > 0 && spec.template === true ? (
        <VariableMenu
          t={t}
          variables={variables}
          disabled={disabled}
          onPick={function insertVariable(variable) {
            const at = input.current?.selectionStart ?? text.length;
            const next = `${text.slice(0, at)}{{ ${variable} }}${text.slice(at)}`;
            setText(next);
            commit(next);
          }}
        />
      ) : null}
    </div>
  );
}
