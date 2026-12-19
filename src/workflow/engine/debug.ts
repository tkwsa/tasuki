import type { JsonValue, Step } from "../schema.ts";
import type { Sequence, SkipCause, StepResult, StepStatus } from "./result.ts";
import type { Runtime } from "./runtime.ts";

/**
 * テスト実行だけで使う、デバッグ用の指定。
 * pins はステップ id ごとに固定した出力（そのステップは動かさずにこれを出力にする）。
 * until のステップまで動かしたら、残りは飛ばす。onEvent は実行の途中経過を受け取る
 */
export type RunDebug = {
  pins?: Record<string, JsonValue>;
  until?: string;
  onEvent?: (event: RunEvent) => void;
};

/** 実行の途中経過。呼んだ先のワークフローの中のステップは流さない（id が別の定義のものなので） */
export type RunEvent =
  | { type: "step-start"; id: string; stepType: Step["type"] }
  | { type: "step-end"; id: string; status: StepStatus; durationMs: number }
  | { type: "llm-text"; id: string; text: string };

/** 途中経過を流す相手。最初のワークフローの中のときだけ流す */
export function emitter(debug: RunDebug | undefined, depth: number): (event: RunEvent) => void {
  const listener = debug?.onEvent;
  return listener === undefined || depth > 1
    ? function ignore() {}
    : function emit(event) {
        listener(event);
      };
}

/** 固定した出力があれば、動かさずに成功したことにする結果を返す（呼んだ先のワークフローでは使わない） */
export function pinnedResult(
  debug: RunDebug | undefined,
  depth: number,
  step: Step,
  redact: (value: JsonValue) => JsonValue,
): { result: StepResult; output: JsonValue } | null {
  const pins = debug?.pins;
  if (depth > 1 || pins === undefined || !Object.hasOwn(pins, step.id)) {
    return null;
  }
  const output = pins[step.id] ?? null;
  const result: StepResult = {
    id: step.id,
    type: step.type,
    status: "succeeded",
    output: redact(output),
    durationMs: 0,
    pinned: true,
  };
  return { result, output };
}

/** 次のステップを飛ばす理由（前が失敗した・filter で止まった・until まで動かし終えた）。動かすなら null */
export function skipCause(sequence: Sequence, runtime: Runtime): SkipCause | null {
  if (sequence.error !== undefined) {
    return { kind: "previous-failed" };
  }
  if (sequence.stoppedBy !== undefined) {
    return { kind: "stopped", by: sequence.stoppedBy };
  }
  return runtime.reachedUntil === undefined ? null : { kind: "until", by: runtime.reachedUntil };
}
