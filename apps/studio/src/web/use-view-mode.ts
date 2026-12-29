import { useEffect, useState } from "react";
import { usePanelRef } from "react-resizable-panels";

/** 中央の見せ方。visual はグラフとフォーム、yaml はエディタだけ、split は全部 */
export type ViewMode = "visual" | "split" | "yaml";

const VIEW_MODES: ViewMode[] = ["visual", "split", "yaml"];
/** 狭い画面では横に並べられないので、全部を出す見せ方を外す */
const NARROW_VIEW_MODES: ViewMode[] = ["visual", "yaml"];

/**
 * 見せ方に合わせてペインを畳む。エディタは畳むだけで外さない
 * （外すと undo の履歴が消え、グラフからの操作を戻せなくなる）。
 * 狭い画面では、フォームはステップを選んだときだけ出す
 */
export function useViewMode(narrow: boolean, hasSelection: boolean) {
  const [chosen, setMode] = useState<ViewMode>("split");
  const mode = narrow && chosen === "split" ? "visual" : chosen;
  const showInspector = mode !== "yaml" && (!narrow || hasSelection);
  const editor = usePanelRef();
  const graph = usePanelRef();
  const inspector = usePanelRef();
  useEffect(
    function applyMode() {
      const shown = {
        editor: mode !== "visual",
        graph: mode !== "yaml",
        inspector: showInspector,
      };
      for (const [key, panel] of [
        ["editor", editor],
        ["graph", graph],
        ["inspector", inspector],
      ] as const) {
        if (shown[key]) {
          panel.current?.expand();
        } else {
          panel.current?.collapse();
        }
      }
    },
    [mode, showInspector, editor, graph, inspector],
  );
  const modes = narrow ? NARROW_VIEW_MODES : VIEW_MODES;
  return { mode, modes, setMode, panels: { editor, graph, inspector } };
}
