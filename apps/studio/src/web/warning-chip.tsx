import type { Messages } from "./messages.ts";
import type { Warnings } from "./use-warnings.ts";

type Props = { t: Messages; warnings: Warnings; onSelect: (path: string) => void };

/** 引けない値の件数。押すと、最初のステップを選んで理由を見せる */
export function WarningChip({ t, warnings, onSelect }: Props) {
  const [first] = warnings.keys();
  return first === undefined ? null : (
    <button
      type="button"
      className="chip warn"
      onClick={function showFirst() {
        onSelect(first);
      }}
    >
      ⚠ {t.brokenCount([...warnings.values()].flat().length)}
    </button>
  );
}
