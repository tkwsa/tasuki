import { useEffect, useRef, useState } from "react";
import { useGroupRef } from "react-resizable-panels";

/** 中央の見せ方。visual はグラフとフォーム、yaml はエディタだけ、split は全部 */
export type ViewMode = "visual" | "split" | "yaml";

const VIEW_MODES: ViewMode[] = ["visual", "split", "yaml"];
/** 狭い画面では横に並べられないので、全部を出す見せ方を外す */
const NARROW_VIEW_MODES: ViewMode[] = ["visual", "yaml"];

/** 上の段の割合（%）。キーは Panel の id */
type Layout = { editor: number; graph: number; inspector: number };

const WIDE_LAYOUTS: Record<ViewMode, Layout> = {
  visual: { editor: 0, graph: 76, inspector: 24 },
  split: { editor: 38, graph: 38, inspector: 24 },
  yaml: { editor: 100, graph: 0, inspector: 0 },
};

/** 覚えておく割合。出すはずのペインが畳まれているなど、見せ方と合わなければ最初の割合にする */
function toRemember(mode: ViewMode, current: Record<string, number>): Layout {
  const initial = WIDE_LAYOUTS[mode];
  const { editor = 0, graph = 0, inspector = 0 } = current;
  const matches =
    editor > 0 === initial.editor > 0 &&
    graph > 0 === initial.graph > 0 &&
    inspector > 0 === initial.inspector > 0;
  return matches ? { editor, graph, inspector } : initial;
}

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
  const layouts = useRef(WIDE_LAYOUTS);
  /** 直前の広い画面での見せ方。狭い画面だったときは null */
  const left = useRef<ViewMode | null>(null);
  // 広い画面では、選び直しても利用者が動かした割合を変えない
  const opened = narrow ? selected : null;
  useEffect(
    function applyMode() {
      // 1 枚ずつ開閉すると、空いた幅の配り方がライブラリ任せになって元の割合に戻らない。
      // 離れるときの割合を見せ方ごとに覚えておき、いつも 3 枚まとめて決める
      if (left.current !== null && group.current !== null) {
        const remembered = toRemember(left.current, group.current.getLayout());
        layouts.current = { ...layouts.current, [left.current]: remembered };
      }
      left.current = narrow ? null : mode;
      group.current?.setLayout(narrow ? narrowLayout(mode, opened) : layouts.current[mode]);
    },
    [mode, narrow, opened, group],
  );
  const modes = narrow ? NARROW_VIEW_MODES : VIEW_MODES;
  return { mode, modes, setMode, group };
}
