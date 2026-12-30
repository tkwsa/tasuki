import type { Step } from "@tasuki/core/workflow/schema.ts";
import { ADD_HEIGHT, type GraphNode, NODE_WIDTH } from "./graph-types.ts";
import type { Messages } from "./messages.ts";
import { describeCondition, stepFields } from "./step-fields.ts";

type Content = Pick<GraphNode, "id" | "badge" | "title" | "fields" | "condition" | "hint">;

/** 流れを変えるステップの、変わり方の説明。loop の中の filter が止めるのは、その要素だけ */
function flowHint(t: Messages, step: Step, inLoop: boolean): string | undefined {
  if (step.type === "filter") {
    return inLoop ? t.filterStopsItem : t.filterStops;
  }
  if (step.type === "approval") {
    return t.approvalStops;
  }
  return step.type === "loop" ? t.loopHint : undefined;
}

/** ステップのノードに書くこと（大きさと位置は含まない） */
export function stepContent(t: Messages, step: Step, path: string): Content {
  const condition = step.if === undefined ? undefined : describeCondition(t, step.if);
  // 列の path は `steps`・`onError`・`steps.2.steps` のどれか
  const hint = flowHint(t, step, path.split(".").length > 2);
  return {
    id: path,
    badge: step.type,
    title: step.id,
    fields: stepFields(t, step),
    ...(condition === undefined ? {} : { condition }),
    ...(hint === undefined ? {} : { hint }),
  };
}

/** 列の最後に足すための枠 */
export function addNode(
  seq: string,
  index: number,
  x: number,
  y: number,
  parent?: string,
): GraphNode {
  return {
    id: `${seq}.+`,
    kind: "add",
    badge: "+",
    title: "",
    fields: [],
    x,
    y,
    width: NODE_WIDTH,
    height: ADD_HEIGHT,
    parent,
    insert: { seq, index },
  };
}
