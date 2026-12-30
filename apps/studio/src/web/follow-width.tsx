import { useReactFlow } from "@xyflow/react";
import { type RefObject, useEffect, useRef } from "react";
import type { Graph } from "./graph-model.ts";
import { initialViewport } from "./initial-viewport.ts";

type Props = {
  graph: Graph;
  /** グラフを出している要素 */
  container: RefObject<HTMLElement | null>;
  /** 利用者が動かしたか拡大したら true。それからは勝手に動かさない */
  moved: RefObject<boolean>;
};

/**
 * 最初の表示範囲を決め、ペインの幅が変わったら（見せ方の切り替えなど）合わせ直す。
 * 高さでは合わせ直さない（狭い画面で設定を開いたときに、選んだノードが動かないように）。ReactFlow の中に置く
 */
export function FollowWidth({ graph, container, moved }: Props) {
  const { setViewport } = useReactFlow();
  const latest = useRef(graph);
  latest.current = graph;
  useEffect(
    function follow() {
      let placed = 0;
      const observer = new ResizeObserver(function resized([entry]) {
        const { width = 0, height = 0 } = entry?.contentRect ?? {};
        if (width === placed || width === 0 || height === 0 || moved.current) {
          return;
        }
        placed = width;
        void setViewport(initialViewport(latest.current, width, height));
      });
      if (container.current !== null) {
        observer.observe(container.current);
      }
      return function stop() {
        observer.disconnect();
      };
    },
    [container, moved, setViewport],
  );
  return null;
}
