import { Background, Controls, ReactFlow } from "@xyflow/react";
import { useCallback, useMemo, useRef } from "react";
import type { Pins } from "./debug/pins.ts";
import { dropIndex } from "./drag-order.ts";
import { toFlowEdges, toFlowNodes } from "./flow-elements.ts";
import { NODE_TYPES } from "./flow-node.tsx";
import { FollowWidth } from "./follow-width.tsx";
import type { Graph, InsertAt } from "./graph-model.ts";
import { EDGE_TYPES } from "./insert-edge.tsx";
import type { Messages } from "./messages.ts";
import type { NodeStatus } from "./run-status.ts";
import { useFlowNodes } from "./use-flow-nodes.ts";
import { useMoved } from "./use-moved.ts";
import { useNarrow, useTouch } from "./use-narrow.ts";
import type { Warnings } from "./use-warnings.ts";

type Props = {
  t: Messages;
  graph: Graph;
  statuses: Map<string, NodeStatus>;
  selected: string | null;
  /** ノードを押したとき。path は yamlLines と同じ形 */
  onSelect: (path: string) => void;
  /** 出力を固定したステップ（id ごと）。ノードに印を付ける */
  pinned: Pins;
  /** 引けない値のあるステップ。ノードに印を付ける */
  warnings: Warnings;
  /** 編集できるときだけ ＋ とドラッグを出す（指で操作する画面では ＋ だけ） */
  editable: boolean;
  onInsert: (at: InsertAt) => void;
  /** toIndex は同じ列の中の、移したあとの位置 */
  onMove: (path: string, toIndex: number) => void;
  /** 変わったときに表示範囲を合わせ直す（別のワークフローを開いたときなど） */
  fitKey: string;
};

/** 定義のグラフ。並べ方は定義から決まり、編集できるときは同じ列の中でだけドラッグで並べ替えられる */
export function GraphView(props: Props) {
  const narrow = useNarrow();
  const touch = useTouch();
  const container = useRef<HTMLDivElement>(null);
  const { t, graph, statuses, selected, editable, pinned, warnings, fitKey } = props;
  // ＋ の押し先は描くたびに変わるので、ノードを作り直さないよう最新のものを参照で引く
  const latest = useRef(props);
  latest.current = props;
  const insertAt = useCallback(function insertAt(at: InsertAt) {
    latest.current.onInsert(at);
  }, []);
  const onInsert = editable ? insertAt : undefined;
  // 指でなぞるとグラフを動かす。並べ替えは設定の欄の上へ・下へで行う
  const draggable = editable && !touch;
  const viewKey = `${fitKey}:${narrow}`;
  // 利用者が表示範囲を動かしたか。別のワークフローを開いたら忘れる
  const { moved, markMoved } = useMoved(viewKey);
  const model = useMemo(
    function buildNodes() {
      return toFlowNodes(graph, { t, statuses, selected, draggable, onInsert, pinned, warnings });
    },
    [t, graph, statuses, selected, draggable, onInsert, pinned, warnings],
  );
  const { nodes, onNodesChange, resetNodes } = useFlowNodes(model);
  const edges = useMemo(
    function buildEdges() {
      return toFlowEdges(graph, { statuses, onInsert });
    },
    [graph, statuses, onInsert],
  );
  return (
    <div className="graph-view" ref={container}>
      <ReactFlow
        key={viewKey}
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        // 最初の倍率は FollowWidth が決める。ここは、手で縮めて全体を見られる下限
        minZoom={0.2}
        maxZoom={1.5}
        onMoveStart={markMoved}
        nodesConnectable={false}
        // 選んだ loop の枠が、中の線の ＋ を覆わないように
        elevateNodesOnSelect={false}
        onNodeClick={function selectNode(_event, node) {
          if (node.type !== "add") {
            props.onSelect(node.id);
          }
        }}
        onNodeDragStop={function reorder(_event, node) {
          const toIndex = dropIndex(graph.nodes, node.id, node.position.y + (node.height ?? 0) / 2);
          toIndex === null ? resetNodes() : latest.current.onMove(node.id, toIndex);
        }}
      >
        <Background gap={20} size={1} />
        <FollowWidth graph={graph} container={container} moved={moved} />
        <Controls
          showInteractive={false}
          fitViewOptions={{ maxZoom: 1 }}
          onZoomIn={markMoved}
          onZoomOut={markMoved}
          onFitView={markMoved}
        />
      </ReactFlow>
    </div>
  );
}
