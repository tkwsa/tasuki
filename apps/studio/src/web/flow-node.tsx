import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import type { GraphNode, InsertAt } from "./graph-model.ts";
import { MAX_FIELDS } from "./graph-types.ts";
import type { Messages } from "./messages.ts";
import { NodeIcon } from "./node-icon.tsx";
import { NodeStatusMark, NodeWarning } from "./node-status.tsx";
import type { NodeStatus } from "./run-status.ts";

export type FlowNodeData = {
  t: Messages;
  node: GraphNode;
  status?: NodeStatus;
  /** add の枠を押したとき */
  onInsert?: (at: InsertAt) => void;
  /** テスト実行で出力を固定している */
  pinned?: boolean;
  /** このステップで引けない値の説明 */
  warnings?: string[] | undefined;
};
export type FlowNode = Node<FlowNodeData>;

function className(base: string, data: FlowNodeData): string {
  return [base, data.node.kind, data.status].filter(Boolean).join(" ");
}

/** 絵・名前・種類・状態の行。どの種類のノードにも出す */
function NodeHead({ data }: { data: FlowNodeData }) {
  const { node, t } = data;
  return (
    <div className="flow-node-head">
      <NodeIcon type={node.badge} />
      <div className="flow-node-name">
        <strong title={node.title}>{node.title}</strong>
        <span className="flow-node-type">{node.badge}</span>
      </div>
      <NodeWarning warnings={data.warnings} />
      {data.pinned === true ? <span className="pin-mark">{t.pinnedMark}</span> : null}
      {data.status === undefined ? null : <NodeStatusMark t={t} status={data.status} />}
    </div>
  );
}

function ConditionRow({ data }: { data: FlowNodeData }) {
  const { node, t } = data;
  return node.condition === undefined ? null : (
    <p className="flow-condition" title={`${node.condition}\n${t.ifHint}`}>
      <span>{t.ifLabel}</span> <code>{node.condition}</code>
    </p>
  );
}

/** トリガーとステップ。上下に線の口を持つ */
export function StepNode({ data }: NodeProps<FlowNode>) {
  const { node } = data;
  return (
    <div className={className("flow-node", data)}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <NodeHead data={data} />
      <ConditionRow data={data} />
      <dl>
        {node.fields.slice(0, MAX_FIELDS).map(function renderField([key, value]) {
          return (
            <div key={key}>
              <dt>{key}</dt>
              <dd title={value}>{value}</dd>
            </div>
          );
        })}
      </dl>
      {node.hint === undefined ? null : <p className="flow-hint">{node.hint}</p>}
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}

/** 中にステップを持つ入れ物（loop と onError） */
export function GroupNode({ data }: NodeProps<FlowNode>) {
  const { node } = data;
  const [items] = node.fields;
  return (
    <div className={className("flow-group", data)}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <NodeHead data={data} />
      <ConditionRow data={data} />
      <p className="flow-hint" title={items?.[1]}>
        {node.hint}
        {items === undefined ? null : <code>{items[1]}</code>}
      </p>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}

/** 列の最後にステップを足す枠 */
export function AddNode({ data }: NodeProps<FlowNode>) {
  const { node, onInsert } = data;
  return (
    <button
      type="button"
      className="flow-add nodrag"
      onClick={function insert() {
        if (node.insert !== undefined) {
          onInsert?.(node.insert);
        }
      }}
    >
      + {node.title}
    </button>
  );
}

export const NODE_TYPES = {
  trigger: StepNode,
  step: StepNode,
  group: GroupNode,
  lane: GroupNode,
  add: AddNode,
};
