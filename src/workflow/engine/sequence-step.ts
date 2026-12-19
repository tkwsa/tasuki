import type { JsonObject, JsonValue, Step } from "../schema.ts";
import { runCall } from "./call.ts";
import { runLoop } from "./loop.ts";
import type { StepResult } from "./result.ts";
import type { Runtime } from "./runtime.ts";
import { runStep } from "./step.ts";
import { elapsed } from "./step-result.ts";

/** 1 ステップを動かした結果。output は後続に渡す生の値（loop / workflow は中で書き足すので無い） */
export type Executed = { result: StepResult; output?: JsonValue; stop?: true };

/** ステップを 1 つ動かす。loop / workflow は中のステップも動かす */
export async function executeStep(
  step: Step,
  context: JsonObject,
  outputs: JsonObject,
  runtime: Runtime,
  begin: number,
): Promise<Executed> {
  if (step.type === "loop") {
    return { result: await runLoop(step, context, outputs, runtime) };
  }
  if (step.type === "workflow") {
    return { result: await runCall(step, context, outputs, runtime) };
  }
  const { input, output, stop } = await runStep(step, context, runtime);
  // 後続のステップには生の値を渡し、結果に残すものだけ伏せ字にする
  const result: StepResult = {
    id: step.id,
    type: step.type,
    status: "succeeded",
    input: runtime.redact(input),
    output: runtime.redact(output),
    durationMs: elapsed(begin),
  };
  return stop === true ? { result, output, stop } : { result, output };
}
