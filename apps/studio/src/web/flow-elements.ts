import type { Edge } from "@xyflow/react";
import type { Pins } from "./debug/pins.ts";
import type { FlowNode } from "./flow-node.tsx";
import type { Graph, InsertAt } from "./graph-model.ts";
import type { Messages } from "./messages.ts";
import type { NodeStatus } from "./run-status.ts";
import type { Warnings } from "./use-warnings.ts";

type View = {
  t: Messages;
  statuses: Map<string, NodeStatus>;
  selected: string | null;
  /** ドラッグで並べ替えられるか */
  draggable: boolean;
  /** 編集できるときだけ渡す。＋ はこれがあるときだけ出す */
  onInsert: ((at: InsertAt) => void) | undefined;
  /** 出力を固定したステップの id */
  pinned: Pins;
  /** 引けない値の説明（path ごと） */
  warnings: Warnings;
};

/** グラフのノードを React Flow のノードにする */
export function toFlowNodes(
  graph: Graph,
  { t, statuses, selected, draggable, onInsert, pinned, warnings }: View,
): FlowNode[] {
  return graph.nodes.map(function (node) {
    const movable = draggable && (node.kind === "step" || node.kind === "group");
    return {
      id: node.id,
      type: node.kind,
      position: { x: node.x, y: node.y },
      width: node.width,
      height: node.height,
      parentId: node.parent,
      extent: node.parent === undefined ? undefined : "parent",
      data: {
        t,
        node,
        status: statuses.get(node.id),
        onInsert,
        warnings: warnings.get(node.id),
        pinned: node.kind !== "trigger" && Object.hasOwn(pinned, node.title),
      },
      selected: node.id === selected,
      draggable: movable,
      connectable: false,
    };
  });
}

/** グラフの線を React Flow の線にする。実行の状態で色を変え、＋ で間に足せるようにする */
export function toFlowEdges(
  graph: Graph,
  { statuses, onInsert }: Pick<View, "statuses" | "onInsert">,
): Edge[] {
  return graph.edges.map(function (edge) {
    const status = statuses.get(edge.target);
    const { insert, label } = edge;
    // 粒を流すのは、いま動いているステップへ入る線だけ（終わった線や飛ばした線は動かさない）
    const flowing = status === "running" || status === "waiting";
    const data = { insert, onInsert, note: label, flowing };
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "insert",
      data,
      className: status,
    };
  });
}
