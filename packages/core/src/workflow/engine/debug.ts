import type { JsonValue, Step } from "../schema.ts";
import type { Sequence, SkipCause, StepResult, StepStatus } from "./result.ts";
import type { Runtime } from "./runtime.ts";

/**
 * テスト実行だけで使う、デバッグ用の指定。
 * pins はステップ id ごとに固定した出力（そのステップは動かさずにこれを出力にする）。
 * until のステップまで動かしたら、残りは飛ばす。onEvent は実行の途中経過を受け取る。
 * signal が中止になったら、通信を打ち切り、残りのステップも onError も動かさない
 */
export type RunDebug = {
  pins?: Record<string, JsonValue>;
  until?: string;
  onEvent?: (event: RunEvent) => void;
  signal?: AbortSignal;
};

/** 実行の途中経過。呼んだ先のワークフローの中のステップは流さない（id が別の定義のものなので）。loop の中は要素ごとに流す */
export type RunEvent =
  | { type: "step-start"; id: string; stepType: Step["type"] }
  | { type: "step-end"; id: string; status: StepStatus }
  | { type: "llm-text"; id: string; text: string };

/** 途中経過を流す（見ている画面が無ければ何もしない） */
export function emit(runtime: Runtime, event: RunEvent): void {
  runtime.debug?.onEvent?.(event);
}

/** 固定した出力があれば、動かさずに成功したことにする結果を返す */
export function pinnedResult(
  runtime: Runtime,
  step: Step,
): { result: StepResult; output: JsonValue } | null {
  const pins = runtime.debug?.pins;
  if (pins === undefined || !Object.hasOwn(pins, step.id)) {
    return null;
  }
  const output = pins[step.id] ?? null;
  const result: StepResult = {
    id: step.id,
    type: step.type,
    status: "succeeded",
    output: runtime.redact(output),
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

/**
 * until のステップを過ぎたら、残りを飛ばすよう印を付ける。そのステップが動かなかった（if が偽・
 * 要素が 0 件の loop の中）ときも、そのステップか、それを中に持つ loop を過ぎた時点で止める
 */
export function markUntil(step: Step, runtime: Runtime): void {
  const until = runtime.debug?.until;
  if (until === undefined || runtime.reachedUntil !== undefined) {
    return;
  }
  const inside =
    step.type === "loop" &&
    step.steps.some(function isUntil(inner) {
      return inner.id === until;
    });
  if (step.id === until || inside) {
    runtime.reachedUntil = until;
  }
}
