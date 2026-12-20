import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { lastOutput, type Pins, pinsBefore } from "./debug/pins.ts";
import { formatJson } from "./format.ts";
import type { Messages } from "./messages.ts";
import { PinEditor } from "./pin-editor.tsx";
import type { PinState } from "./use-pins.ts";

/** 選んだステップのテスト用の操作。workflow が null（定義が読めない）なら動かせない */
export type DebugProps = {
  workflow: Workflow | null;
  run: RunResult | null;
  pins: PinState;
  busy: boolean;
  onRun: (debug: { pins: Pins; until: string }) => void;
};

type Props = DebugProps & { t: Messages; path: string; stepId: string };

/** このステップだけ試す・ここまで実行・固定した出力 */
export function DebugSection({ t, path, stepId, workflow, run, pins, busy, onRun }: Props) {
  const pinned = pins.pins[stepId];
  const last = lastOutput(run, stepId);
  const disabled = busy || workflow === null;
  return (
    <section className="debug-section">
      <h3>{t.debugTitle}</h3>
      <div className="inspector-buttons">
        <button
          type="button"
          disabled={disabled}
          onClick={function testStep() {
            if (workflow !== null) {
              onRun({ pins: pinsBefore(workflow, path, run, pins.pins), until: stepId });
            }
          }}
        >
          {t.testStep}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={function runUntil() {
            onRun({ pins: pins.pins, until: stepId });
          }}
        >
          {t.runUntil}
        </button>
        <button
          type="button"
          disabled={last === undefined}
          onClick={function pinLast() {
            pins.pin(stepId, last);
          }}
        >
          {t.pinLast}
        </button>
      </div>
      <PinEditor
        key={`${stepId}:${pinned === undefined ? "" : formatJson(pinned)}`}
        t={t}
        value={pinned}
        onChange={function change(value) {
          pins.pin(stepId, value);
        }}
      />
      <p className="muted">{t.pinHint}</p>
    </section>
  );
}
