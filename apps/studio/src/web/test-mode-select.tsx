import type { LlmCost } from "./debug/llm-cost.ts";
import type { Messages } from "./messages.ts";
import type { TestMode } from "./use-test-mode.ts";

type Props = {
  t: Messages;
  mode: TestMode;
  cost: LlmCost;
  busy: boolean;
};

/** テスト実行で外部を呼ぶかの切り替え。実際に呼ぶと LLM の料金がかかるときは、そのことを出す */
export function TestModeSelect({ t, mode, cost, busy }: Props) {
  if (!mode.selectable) {
    return null;
  }
  return (
    <>
      {mode.simulate || cost === null ? null : (
        <span className="chip warn" role="status">
          {t.llmCost[cost]}
        </span>
      )}
      <select
        aria-label={t.testMode}
        title={t.testMode}
        disabled={busy}
        value={mode.simulate ? "simulate" : "external"}
        onChange={function change(event) {
          mode.choose(event.target.value === "simulate");
        }}
      >
        <option value="simulate">{t.testModes.simulate}</option>
        <option value="external">{t.testModes.external}</option>
      </select>
    </>
  );
}
