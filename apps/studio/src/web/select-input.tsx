import { toText } from "./edit/field-value.ts";
import type { FieldSpec } from "./edit/step-catalog.ts";

type Props = {
  spec: FieldSpec;
  value: unknown;
  disabled: boolean;
  onCommit: (value: unknown) => void;
};

/** 決まった値から選ぶ項目。選んだときにすぐ書く */
export function SelectInput({ spec, value, disabled, onCommit }: Props) {
  return (
    <select
      aria-label={spec.key}
      value={toText(spec.kind, value)}
      disabled={disabled}
      onChange={function choose(event) {
        onCommit(event.target.value === "" ? undefined : event.target.value);
      }}
    >
      {(spec.options ?? []).map(function renderOption(option) {
        return (
          <option key={option} value={option}>
            {option}
          </option>
        );
      })}
    </select>
  );
}
