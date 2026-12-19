import { useState } from "react";
import type { JsonValue } from "../workflow/schema.ts";
import { formatJson } from "./format.ts";
import type { Messages } from "./messages.ts";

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
          try {
            const parsed = text.trim() === "" ? undefined : (JSON.parse(text) as JsonValue);
            setInvalid(false);
            onChange(parsed);
          } catch {
            setInvalid(true);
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
