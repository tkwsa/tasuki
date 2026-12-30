import type { Messages } from "./messages.ts";
import type { NodeStatus } from "./run-status.ts";

/** 形だけでも見分けられる印 */
const MARKS: Record<NodeStatus, string> = {
  succeeded: "✓",
  failed: "✕",
  skipped: "↷",
  running: "▶",
  waiting: "…",
  pending: "○",
};

/** ノードの実行の状態。色・印・文字の 3 つで出す */
export function NodeStatusMark({ t, status }: { t: Messages; status: NodeStatus }) {
  return (
    <span className="node-status" data-status={status}>
      <span aria-hidden="true">{MARKS[status]}</span> {t.nodeStatus[status]}
    </span>
  );
}

/** 引けない値があるステップの印。内容は設定の欄にも出る */
export function NodeWarning({ warnings }: { warnings: string[] | undefined }) {
  const text = warnings?.join("\n");
  return text === undefined ? null : (
    <span className="node-warning" role="img" title={text} aria-label={text}>
      ⚠
    </span>
  );
}
