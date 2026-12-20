import type { JsonValue } from "@tasuki/core/workflow/schema.ts";
import { useState } from "react";
import { fromText } from "./edit/field-value.ts";
import type { FieldSpec } from "./edit/step-catalog.ts";
import { formatJson } from "./format.ts";
import type { Messages } from "./messages.ts";

const PIN_FIELD: FieldSpec = { key: "pin", kind: "json" };

type Props = {
  t: Messages;
  value: JsonValue | undefined;
  /** undefined なら固定を外す */
  onChange: (value: JsonValue | undefined) => void;
};

/** 固定した出力を JSON で書く。離れたときに読み、空なら固定を外す */
export function PinEditor({ t, value, onChange }: Props) {
  const [text, setText] = useState(value === undefined ? "" : formatJson(value));
  const [invalid, setInvalid] = useState(false);
  return (
    <div className="inspector-field">
      <span>{t.pinnedOutput}</span>
      <textarea
        rows={4}
        spellCheck={false}
        aria-label={t.pinnedOutput}
        aria-invalid={invalid}
        value={text}
        onChange={function edit(event) {
          setText(event.target.value);
        }}
        onBlur={function commit() {
          const parsed = fromText(PIN_FIELD, text);
          setInvalid(!parsed.ok);
          if (parsed.ok) {
            onChange(parsed.value as JsonValue | undefined);
          }
        }}
      />
      {invalid ? <span className="failed">{t.invalidJson}</span> : null}
      {value === undefined ? null : (
        <button
          type="button"
          onClick={function unpin() {
            onChange(undefined);
          }}
        >
          {t.unpin}
        </button>
      )}
    </div>
  );
}
