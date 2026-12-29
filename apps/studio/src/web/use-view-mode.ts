import { useEffect, useRef, useState } from "react";
import { useGroupRef } from "react-resizable-panels";

/** 中央の見せ方。visual はグラフとフォーム、yaml はエディタだけ、split は全部 */
export type ViewMode = "visual" | "split" | "yaml";

const VIEW_MODES: ViewMode[] = ["visual", "split", "yaml"];
/** 狭い画面では横に並べられないので、全部を出す見せ方を外す */
const NARROW_VIEW_MODES: ViewMode[] = ["visual", "yaml"];

/** 上の段の割合（%）。キーは Panel の id */
type Layout = { editor: number; graph: number; inspector: number };

const SPLIT_LAYOUT: Layout = { editor: 38, graph: 38, inspector: 24 };

/** split はそのときの割合。visual はエディタの分をグラフに足す */
function wideLayout(mode: ViewMode, split: Layout): Layout {
  if (mode === "yaml") {
    return { editor: 100, graph: 0, inspector: 0 };
  }
  return mode === "split"
    ? split
    : { editor: 0, graph: split.editor + split.graph, inspector: split.inspector };
}

/** 畳まれたペインがあれば、split に戻したときに全部が出るように最初の割合にする */
function toSplitLayout(current: Record<string, number>): Layout {
  const { editor = 0, graph = 0, inspector = 0 } = current;
  return Math.min(editor, graph, inspector) > 0 ? { editor, graph, inspector } : SPLIT_LAYOUT;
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
  const split = useRef(SPLIT_LAYOUT);
  const wasSplit = useRef(false);
  // 広い画面では、選び直しても利用者が動かした割合を変えない
  const opened = narrow ? selected : null;
  useEffect(
    function applyMode() {
      // 1 枚ずつ開閉すると、空いた幅の配り方がライブラリ任せになって元の割合に戻らない。
      // split を離れるときの割合を覚えておき、いつも 3 枚まとめて決める
      if (wasSplit.current && !narrow && group.current !== null) {
        split.current = toSplitLayout(group.current.getLayout());
      }
      wasSplit.current = !narrow && mode === "split";
      group.current?.setLayout(
        narrow ? narrowLayout(mode, opened) : wideLayout(mode, split.current),
      );
    },
    [mode, narrow, opened, group],
  );
  const modes = narrow ? NARROW_VIEW_MODES : VIEW_MODES;
  return { mode, modes, setMode, group };
}
