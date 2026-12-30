import type { Graph } from "./graph-model.ts";

/** これより小さいと、ノードの文字が読みづらい */
const READABLE_ZOOM = 0.85;
const MARGIN = 24;

type Viewport = { x: number; y: number; zoom: number };

/**
 * 開いたときの表示範囲。全体が読める大きさで入るなら全体を中央に出し、
 * 入らなければ縮めずに、トリガーのある上端から出す（続きは動かして見る）。
 * 幅が足りないときは、onError の列より steps の列を先に見せる
 */
export function initialViewport(graph: Graph, width: number, height: number): Viewport {
  const roots = graph.nodes.filter(function (node) {
    return node.parent === undefined;
  });
  function edge(side: "right" | "bottom", nodes: typeof roots): number {
    return Math.max(
      0,
      ...nodes.map(function (node) {
        return side === "right" ? node.x + node.width : node.y + node.height;
      }),
    );
  }
  const main = roots.filter(function (node) {
    return !node.id.startsWith("onError");
  });
  const [all, column] = [edge("right", roots), edge("right", main)];
  const bottom = edge("bottom", roots);
  const [roomX, roomY] = [width - MARGIN * 2, height - MARGIN * 2];
  const fit = Math.min(1, roomX / all, roomY / bottom);
  const zoom = fit >= READABLE_ZOOM ? fit : Math.min(1, Math.max(READABLE_ZOOM, roomX / all));
  const shown = all * zoom <= roomX ? all : column;
  return {
    // steps の列も入りきらないほど狭ければ、左端を合わせる
    x: Math.max(MARGIN, (width - shown * zoom) / 2),
    y: Math.max(MARGIN, (height - bottom * zoom) / 2),
    zoom,
  };
}
