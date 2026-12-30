import type { Step } from "@tasuki/core/workflow/schema.ts";
import { addNode, stepContent } from "./graph-content.ts";
import {
  ADD_HEIGHT,
  CONDITION_HEIGHT,
  centerIn,
  GAP,
  type GraphEdge,
  type GraphNode,
  HEADER,
  NODE_WIDTH,
  nodeHeight,
  PAD,
} from "./graph-types.ts";
import type { Messages } from "./messages.ts";

/** 並べるときの前提。editable なら列の最後に足すための枠を置く */
export type LayoutContext = { t: Messages; editable: boolean };

export type Placed = { nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number };

function stepNode(ctx: LayoutContext, step: Step, path: string, x: number, y: number): Placed {
  const base = { ...stepContent(ctx.t, step, path), x, y };
  const { condition } = base;
  if (step.type !== "loop") {
    const height = nodeHeight(base);
    const node = { ...base, kind: "step" as const, width: NODE_WIDTH, height };
    return { nodes: [node], edges: [], width: NODE_WIDTH, height };
  }
  const header = HEADER + (condition === undefined ? 0 : CONDITION_HEIGHT);
  const inner = column(ctx, step.steps, `${path}.steps`, PAD, header, path);
  const width = Math.max(NODE_WIDTH, inner.width) + PAD * 2;
  const height = header + inner.height + PAD;
  const group = { ...base, kind: "group" as const, width, height };
  return { nodes: [group, ...inner.nodes], edges: inner.edges, width, height };
}

/** ステップを上から下へ並べ、前後を線でつなぐ（線の ＋ で間に足せる）。parent があれば中のノードに付ける */
export function column(
  ctx: LayoutContext,
  steps: Step[],
  prefix: string,
  x: number,
  y: number,
  parent?: string,
): Placed {
  const placed: Placed = { nodes: [], edges: [], width: 0, height: 0 };
  let top = y;
  steps.forEach(function (step, index) {
    const path = `${prefix}.${index}`;
    const part = stepNode(ctx, step, path, x, top);
    const [head] = part.nodes;
    if (head !== undefined && parent !== undefined) {
      head.parent = parent;
    }
    placed.nodes.push(...part.nodes);
    placed.edges.push(...part.edges);
    if (index > 0) {
      const source = `${prefix}.${index - 1}`;
      const insert = { seq: prefix, index };
      const label = steps[index - 1]?.type === "filter" ? { label: ctx.t.filterPassed } : {};
      placed.edges.push({ id: `${source}->${path}`, source, target: path, insert, ...label });
    }
    top += part.height + GAP;
    placed.width = Math.max(placed.width, part.width);
  });
  if (ctx.editable) {
    placed.nodes.push(addNode(prefix, steps.length, x, top, parent));
    top += ADD_HEIGHT + GAP;
    placed.width = Math.max(placed.width, NODE_WIDTH);
  }
  const own = placed.nodes.filter(function (node) {
    return node.parent === parent;
  });
  centerIn(own, x, placed.width);
  placed.height = Math.max(0, top - y - GAP);
  return placed;
}
