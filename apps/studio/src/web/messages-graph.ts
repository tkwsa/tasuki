import type { NodeStatus } from "./run-status.ts";

/** グラフの文言 */
export type GraphMessages = {
  graph: string;
  staleGraph: string;
  onError: string;
  /** 実行の状態。色だけに頼らないよう、ノードに文字でも出す */
  nodeStatus: Record<NodeStatus, string>;
  ifLabel: string;
  /** if が偽のときに起きること */
  ifHint: string;
  /** filter の次の線に添える */
  filterPassed: string;
  /** filter が偽のときに起きること */
  filterStops: string;
  filterStopsItem: string;
  /** 承認されなかったときに起きること */
  approvalStops: string;
  loopHint: string;
  onErrorHint: string;
};

export const GRAPH_MESSAGES: Record<"ja" | "en", GraphMessages> = {
  ja: {
    graph: "グラフ",
    staleGraph: "定義にエラーがあるので、最後に正しかったときのグラフを出している",
    onError: "失敗したとき（onError）",
    nodeStatus: {
      succeeded: "成功",
      failed: "失敗",
      skipped: "飛ばした",
      running: "実行中",
      waiting: "待機中",
      pending: "まだ",
    },
    ifLabel: "もし",
    ifHint: "満たさなければ、このステップだけ飛ばして次へ進む",
    filterPassed: "満たしたら",
    filterStops: "満たさなければ、ここで終わる",
    filterStopsItem: "満たさなければ、次の要素へ",
    approvalStops: "却下か期限切れなら、ここで終わる",
    loopHint: "要素ごとに、上から順に動かす",
    onErrorHint: "左のどれかが失敗したときだけ動く",
  },
  en: {
    graph: "Graph",
    staleGraph: "The definition has errors, so this is the graph from when it was last valid",
    onError: "When a step fails (onError)",
    nodeStatus: {
      succeeded: "Done",
      failed: "Failed",
      skipped: "Skipped",
      running: "Running",
      waiting: "Waiting",
      pending: "Pending",
    },
    ifLabel: "if",
    ifHint: "When false, only this step is skipped and the run goes on",
    filterPassed: "if true",
    filterStops: "When false, the run ends here",
    filterStopsItem: "When false, goes to the next item",
    approvalStops: "If rejected or expired, the run ends here",
    loopHint: "Runs top to bottom for each item",
    onErrorHint: "Runs only when a step on the left fails",
  },
};
