import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { llmCost } from "./debug/llm-cost.ts";
import { lastOutput, type Pins, pinsBefore } from "./debug/pins.ts";
import { formatJson } from "./format.ts";
import type { Messages } from "./messages.ts";
import { PinEditor } from "./pin-editor.tsx";
import type { PinState } from "./use-pins.ts";

/** 選んだステップのテスト用の操作。workflow が null（定義が読めない）なら動かせない */
export type DebugProps = {
  workflow: Workflow | null;
  run: RunResult | null;
  /** run が、今の定義とは違う定義で動いたもの */
  stale: boolean;
  pins: PinState;
  busy: boolean;
  /** 模擬ではなく、外部を実際に呼ぶ */
  external: boolean;
  onRun: (debug: { pins: Pins; until: string }) => void;
};

type Props = DebugProps & { t: Messages; path: string; stepId: string };

/** このステップだけ試す・ここまで実行・固定した出力 */
export function DebugSection(props: Props) {
  const { t, path, stepId, workflow, run, pins, busy, external, onRun } = props;
  const pinned = pins.pins[stepId];
  // 模擬の出力は固定させない（実際に呼ぶ実行に、作り物の値が混ざるため）
  const last = run?.simulated ? undefined : lastOutput(run, stepId);
  // 実際に呼ぶときは、模擬の実行の出力を前のステップの出力として使わない
  const usable = external && run?.simulated ? null : run;
  const stepPins = workflow === null ? {} : pinsBefore(workflow, path, usable, pins.pins);
  const costs = external
    ? [
        { label: t.testStep, cost: llmCost(workflow, stepPins, path) },
        { label: t.runUntil, cost: llmCost(workflow, pins.pins, path) },
      ]
    : [];
  const disabled = busy || workflow === null;
  return (
    <section className="debug-section">
      <h3>{t.debugTitle}</h3>
      <div className="inspector-buttons">
        <button
          type="button"
          disabled={disabled}
          onClick={function testStep() {
            onRun({ pins: stepPins, until: stepId });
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
      {costs.map(function renderCost({ label, cost }) {
        return cost === null ? null : (
          <p key={label} className="cost">
            {label}: {t.llmCost[cost]}
          </p>
        );
      })}
      {props.stale && usable !== null ? <p className="stale-note">{t.staleOutputs}</p> : null}
      {external && usable === null ? <p className="muted">{t.runsBefore}</p> : null}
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
