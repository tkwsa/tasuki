import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
} from "@xyflow/react";
import type { InsertAt } from "./graph-model.ts";

export type InsertEdgeData = {
  insert?: InsertAt;
  onInsert?: (at: InsertAt) => void;
  /** 線の横に添える、進む条件 */
  note?: string;
  /** いま動いているステップへ入る線 */
  flowing?: boolean;
};
export type InsertEdgeType = Edge<InsertEdgeData, "insert">;

/** ステップの間の線。真ん中の ＋ で、その位置にステップを足す */
export function InsertEdge(props: EdgeProps<InsertEdgeType>) {
  const [path, labelX, labelY] = getSmoothStepPath(props);
  const insert = props.data?.insert;
  const onInsert = props.data?.onInsert;
  const note = props.data?.note;
  return (
    <>
      <BaseEdge id={props.id} path={path} />
      {props.data?.flowing === true ? (
        <circle className="edge-particle" r={4}>
          <animateMotion dur="0.9s" repeatCount="indefinite" path={path} />
        </circle>
      ) : null}
      {note === undefined ? null : (
        <EdgeLabelRenderer>
          <span
            className="edge-note"
            style={{ transform: `translate(16px, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {note}
          </span>
        </EdgeLabelRenderer>
      )}
      {insert === undefined || onInsert === undefined ? null : (
        <EdgeLabelRenderer>
          <button
            type="button"
            className="edge-insert nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            aria-label="+"
            onClick={function insertHere() {
              onInsert(insert);
            }}
          >
            +
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const EDGE_TYPES = { insert: InsertEdge };
