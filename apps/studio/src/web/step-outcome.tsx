import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import type { Messages } from "./messages.ts";
import { outcomeAt } from "./run-status.ts";
import { StepList } from "./step-result.tsx";

type Props = { t: Messages; workflow: Workflow | null; run: RunResult | null; path: string };

/** 選んだステップの、いまグラフに重ねている実行での状態・入力・出力 */
export function StepOutcome({ t, workflow, run, path }: Props) {
  const outcome = workflow === null || run === null ? null : outcomeAt(workflow, run, path);
  if (outcome === null) {
    return null;
  }
  return (
    <section className="step-outcome">
      <h3>
        {t.stepOutcome}
        {outcome.index === undefined ? null : ` (${t.iterationIndex(outcome.index)})`}
      </h3>
      <StepList t={t} steps={[outcome.step]} />
    </section>
  );
}
