import { ConditionRow } from "./condition-row.tsx";
import {
  type ConditionForm,
  NEW_ROW,
  type Row,
  readCondition,
  writeCondition,
} from "./edit/condition-form.ts";
import type { FieldSpec } from "./edit/step-catalog.ts";
import { FieldInput } from "./field-input.tsx";
import type { Messages } from "./messages.ts";

type Props = {
  t: Messages;
  spec: FieldSpec;
  value: unknown;
  variables: string[];
  disabled: boolean;
  onCommit: (value: unknown) => void;
};

/** if と filter の条件。組み合わせを選び、条件を 1 行ずつ足す。フォームで表せない形は JSON で直す */
export function ConditionInput(props: Props) {
  const { t, spec, value, variables, disabled, onCommit } = props;
  const form = readCondition(value);
  if (form === null && value !== undefined) {
    return <FieldInput {...props} />;
  }
  const rows = form?.rows ?? [];

  function commit(next: ConditionForm): void {
    onCommit(writeCondition(next));
  }
  function changeMode(mode: string): void {
    if (mode === "none") {
      onCommit(undefined);
    } else {
      commit({ mode: mode as ConditionForm["mode"], rows: rows.length === 0 ? [NEW_ROW] : rows });
    }
  }
  function replaceRow(index: number, next: Row[]): void {
    if (form !== null) {
      commit({ ...form, rows: rows.toSpliced(index, 1, ...next) });
    }
  }

  return (
    <div className="condition-input">
      <select
        aria-label={`${spec.key}: ${t.conditionMode}`}
        value={form?.mode ?? "none"}
        disabled={disabled}
        onChange={function choose(event) {
          changeMode(event.target.value);
        }}
      >
        {Object.entries(t.conditionModes).map(function renderMode([mode, label]) {
          // 複数あるときに「1 つ」を選ぶと条件が消えるので、先に減らしてもらう
          const blocked = mode === "one" && rows.length > 1;
          return mode === "none" && spec.required === true ? null : (
            <option key={mode} value={mode} disabled={blocked}>
              {label}
            </option>
          );
        })}
      </select>
      {rows.map(function renderRow(row, index) {
        return (
          <ConditionRow
            // 値を鍵に含めると、確定したときに作り直されて次の欄へ移したフォーカスが消える
            key={`row-${index}`}
            t={t}
            row={row}
            variables={variables}
            disabled={disabled}
            onChange={function change(next) {
              replaceRow(index, [next]);
            }}
            onRemove={
              rows.length === 1
                ? undefined
                : function remove() {
                    replaceRow(index, []);
                  }
            }
          />
        );
      })}
      {form === null ? null : (
        <button
          type="button"
          className="condition-add"
          disabled={disabled}
          onClick={function add() {
            commit({ mode: form.mode === "one" ? "all" : form.mode, rows: [...rows, NEW_ROW] });
          }}
        >
          {t.addCondition}
        </button>
      )}
    </div>
  );
}
