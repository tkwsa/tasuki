import { type Runtime, StepError } from "./runtime.ts";

const CANCELLED = "テスト実行を途中で止めた";

export function isCancelled(runtime: Runtime): boolean {
  return runtime.signal?.aborted === true;
}

/** 止められていたら、次のステップを動かさずに失敗にする（残りは「前のステップが失敗した」で飛ばす） */
export function throwIfCancelled(runtime: Runtime): void {
  if (isCancelled(runtime)) {
    throw new StepError(CANCELLED, {});
  }
}

/** 通信を打ち切ったときの例外の文は環境やライブラリで違うので、止めたと分かる文にそろえる */
export function describeFailure(caught: unknown, runtime: Runtime): unknown {
  return isCancelled(runtime)
    ? new StepError(CANCELLED, caught instanceof StepError ? caught.input : {})
    : caught;
}
