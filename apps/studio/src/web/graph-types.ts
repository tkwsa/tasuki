import type { Field } from "./format.ts";

/** add は編集できるときだけ出す、列の最後に足すための枠 */
export type NodeKind = "trigger" | "step" | "group" | "lane" | "add";

/** ステップを足す位置。seq は列の path（`steps`、`steps.2.steps`、`onError`） */
export type InsertAt = { seq: string; index: number };

/** グラフの 1 ノード。path は yamlLines と同じ形（`steps.0` など） */
export type GraphNode = {
  id: string;
  kind: NodeKind;
  badge: string;
  title: string;
  fields: Field[];
  /** if の条件。満たさなければこのステップだけ飛ばす */
  condition?: string;
  /** このノードで流れがどう変わるか（filter・loop・onError） */
  hint?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 入れ物（loop / onError）の中なら、その入れ物の id。座標は入れ物の左上から */
  parent?: string;
  /** add の枠が足す位置 */
  insert?: InsertAt;
};

/** insert があれば、線の上の ＋ でその位置にステップを足せる。label は、進む条件（filter の次の線） */
export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  insert?: InsertAt;
  label?: string;
};

export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };

export const NODE_WIDTH = 280;
export const GAP = 44;
export const ADD_HEIGHT = 32;
export const PAD = 16;
export const HEADER = 76;
/** 入れ物の見出しの、if の 1 行分 */
export const CONDITION_HEIGHT = 20;
export const LANE_GAP = 72;

/** ノードに出す項目の数。残りは設定の欄で見る */
export const MAX_FIELDS = 2;
const HEAD_HEIGHT = 48;
const ROW_HEIGHT = 20;

/** ノードの高さ。出す行（if・項目・流れの説明）の分だけ高くする */
export function nodeHeight({
  fields,
  condition,
  hint,
}: Pick<GraphNode, "fields" | "condition" | "hint">): number {
  const extra = (condition === undefined ? 0 : 1) + (hint === undefined ? 0 : 1);
  return HEAD_HEIGHT + (Math.min(fields.length, MAX_FIELDS) + extra) * ROW_HEIGHT;
}

/** 幅の違うノードを、同じ中心線にそろえる（線がまっすぐになる） */
export function centerIn(nodes: GraphNode[], x: number, width: number): void {
  for (const node of nodes) {
    node.x = x + (width - node.width) / 2;
  }
}
