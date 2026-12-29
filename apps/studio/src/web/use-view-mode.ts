import { useEffect, useRef, useState } from "react";
import { useGroupRef, usePanelRef } from "react-resizable-panels";

/** 中央の見せ方。visual はグラフとフォーム、yaml はエディタだけ、split は全部 */
export type ViewMode = "visual" | "split" | "yaml";

const VIEW_MODES: ViewMode[] = ["visual", "split", "yaml"];
/** 狭い画面では横に並べられないので、全部を出す見せ方を外す */
const NARROW_VIEW_MODES: ViewMode[] = ["visual", "yaml"];

/** 上の段の割合（%）。キーは Panel の id */
type Layout = { editor: number; graph: number; inspector: number };

const WIDE_LAYOUT: Layout = { editor: 38, graph: 38, inspector: 24 };

function narrowLayout(mode: ViewMode, selected: string | null): Layout {
  if (mode === "yaml") {
    return { editor: 100, graph: 0, inspector: 0 };
  }
  return selected === null
    ? { editor: 0, graph: 100, inspector: 0 }
    : { editor: 0, graph: 50, inspector: 50 };
}

/**
 * 見せ方に合わせてペインを畳む。エディタは畳むだけで外さない
 * （外すと undo の履歴が消え、グラフからの操作を戻せなくなる）。
 * 狭い画面では、フォームはステップを選んだときだけ出す
 */
export function useViewMode(narrow: boolean, selected: string | null) {
  const [chosen, setMode] = useState<ViewMode>("split");
  const mode = narrow && chosen === "split" ? "visual" : chosen;
  const group = useGroupRef();
  const editor = usePanelRef();
  const graph = usePanelRef();
  const inspector = usePanelRef();
  const wasNarrow = useRef(narrow);
  // 広い画面では、選び直しても利用者が動かした割合を変えない
  const opened = narrow ? selected : null;
  useEffect(
    function applyMode() {
      // ライブラリは前の幅での割合を引き継ぐので、狭い画面と、広い画面に戻ったときは割合を決め直す
      const widened = wasNarrow.current && !narrow;
      wasNarrow.current = narrow;
      if (narrow) {
        group.current?.setLayout(narrowLayout(mode, opened));
        return;
      }
      if (widened) {
        group.current?.setLayout(WIDE_LAYOUT);
      }
      const shown = {
        editor: mode !== "visual",
        graph: mode !== "yaml",
        inspector: mode !== "yaml",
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
    [mode, narrow, opened, group, editor, graph, inspector],
  );
  const modes = narrow ? NARROW_VIEW_MODES : VIEW_MODES;
  return { mode, modes, setMode, group, panels: { editor, graph, inspector } };
}
