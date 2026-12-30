import { OPERATORS, type Operator, type Row, withOperator } from "./edit/condition-form.ts";
import type { FieldSpec } from "./edit/step-catalog.ts";
import { FieldInput } from "./field-input.tsx";
import type { Messages } from "./messages.ts";

const VALUE: FieldSpec = { key: "value", kind: "text", template: true, required: true };

/** 比べる相手の欄。正規表現はテンプレートとして描画されないので、値を入れるメニューを出さない */
function operandSpec(t: Messages, operator: Operator): FieldSpec {
  const base = { key: t.operand, required: true } as const;
  if (operator === "matches") {
    return { ...base, kind: "pattern" };
  }
  return OPERATORS[operator] === "number"
    ? { ...base, kind: "number" }
    : { ...base, kind: "text", template: true };
}

type Props = {
  t: Messages;
  row: Row;
  variables: string[];
  disabled: boolean;
  onChange: (row: Row) => void;
  /** 無ければ消すボタンを出さない */
  onRemove: (() => void) | undefined;
};

/** 条件 1 つ。値・比べ方・相手 */
export function ConditionRow({ t, row, variables, disabled, onChange, onRemove }: Props) {
  const { value, operator, operand } = row;
  const kind = OPERATORS[operator];
  const spec = operandSpec(t, operator);
  return (
    <div className="condition-row">
      <FieldInput
        key={`value:${value}`}
        t={t}
        spec={VALUE}
        value={value}
        variables={variables}
        disabled={disabled}
        onCommit={function changeValue(next) {
          onChange({ ...row, value: String(next) });
        }}
      />
      <select
        aria-label={t.operator}
        value={operator}
        disabled={disabled}
        onChange={function changeOperator(event) {
          onChange(withOperator(row, event.target.value as Operator));
        }}
      >
        {Object.entries(t.operators).map(function renderOperator([key, label]) {
          return (
            <option key={key} value={key}>
              {label}
            </option>
          );
        })}
      </select>
      {kind === "boolean" ? (
        <select
          aria-label={t.operand}
          value={String(operand)}
          disabled={disabled}
          onChange={function changeExists(event) {
            onChange({ ...row, operand: event.target.value === "true" });
          }}
        >
          <option value="true">{t.yes}</option>
          <option value="false">{t.no}</option>
        </select>
      ) : (
        <FieldInput
          key={`${operator}:${operand}`}
          t={t}
          spec={spec}
          value={operand}
          variables={variables}
          disabled={disabled}
          onCommit={function changeOperand(next) {
            onChange({ ...row, operand: next as Row["operand"] });
          }}
        />
      )}
      {onRemove === undefined ? null : (
        <button type="button" className="condition-remove" disabled={disabled} onClick={onRemove}>
          {t.removeCondition}
        </button>
      )}
    </div>
  );
}
