import type { JsonObject, JsonValue, StepType } from "../schema.ts";
import type { RunDebug } from "./debug.ts";
import type { LlmFailure } from "./llm-failure.ts";

export type RunMode = "live" | "test";
export type RunSource = "slack" | "schedule" | "webhook" | "ui";
/**
 * ステップの失敗ではない理由で失敗した実行の、その理由。
 * interrupted: 時間切れや再起動で途中で切れた / missing-definition: 定義が無いか読めない /
 * version-mismatch: 積んだあとに定義が変わった / cancelled: 人が止めた /
 * unknown-outcome: 外への書き込みなどが済んだか分からない（人が確かめる）
 */
export type RunCause =
  "interrupted" | "missing-definition" | "version-mismatch" | "cancelled" | "unknown-outcome";
/**
 * id・mode・source は結果に記録する（id が無ければ作る）。debug と simulate はテスト実行のときだけ効く。
 * simulate なら外部を一切呼ばない
 */
export type RunOptions = {
  id?: string;
  mode: RunMode;
  source: RunSource;
  debug?: RunDebug;
  simulate?: boolean;
  /** 途中から動かし直すときの、最初に動き始めた時刻 */
  startedAt?: string;
};
export type StepStatus = "succeeded" | "failed" | "skipped";

/** skipped になった理由。画面はこれを各言語の文に直す */
export type SkipCause =
  | { kind: "previous-failed" }
  | { kind: "stopped"; by: string }
  | { kind: "condition-false" }
  | { kind: "until"; by: string };

export function describeSkip(cause: SkipCause): string {
  switch (cause.kind) {
    case "previous-failed":
      return "前のステップが失敗した";
    case "stopped":
      return `${cause.by} で止まった`;
    case "condition-false":
      return "if の条件を満たさない";
    case "until":
      return `${cause.by} までで止めた`;
  }
}

export type StepResult = {
  id: string;
  type: StepType;
  status: StepStatus;
  /** skipped の理由（ログ向けの日本語の文） */
  reason?: string;
  /** skipped の理由（画面で文言を選ぶため） */
  skip?: SkipCause;
  input?: JsonObject;
  output?: JsonValue;
  error?: string;
  /** failed のうち、済んだか分からないもの */
  unknown?: true;
  /** llm が、どの上限で止まったか、API の失敗か */
  failure?: LlmFailure;
  durationMs: number;
  /** テスト実行で、動かさずに固定した出力を使った */
  pinned?: true;
  /** loop の、要素ごとのステップの結果 */
  iterations?: { index: number; item: JsonValue; steps: StepResult[] }[];
  /** workflow の、呼んだ先の定義の版 */
  workflowVersion?: string;
  /** workflow の、呼んだ先のステップの結果 */
  calls?: StepResult[];
};

export type RunResult = {
  /** 本番の実行では Job の id と同じ（Cloudflare では Workflows の instance の id でもある） */
  id: string;
  workflowId: string;
  workflowName: string;
  /** 動かした定義の版（動かせなかったときは、積んだときの版）。この項目ができる前の履歴には無い */
  workflowVersion?: string;
  mode: RunMode;
  /** 外部を呼ばない模擬の実行だった */
  simulated?: true;
  source: RunSource;
  status: "succeeded" | "failed";
  /** ステップの失敗や成功では無い（この項目ができる前の履歴にも無い） */
  cause?: RunCause;
  startedAt: string;
  finishedAt: string;
  trigger: JsonObject;
  steps: StepResult[];
  /** 失敗したときの、失敗したステップと理由 */
  error?: { stepId: string; message: string };
  /** filter で止まったときの、そのステップ */
  stoppedBy?: string;
  /** 失敗して onError を動かしたときの、そのステップの結果 */
  onError?: StepResult[];
};

export type Sequence = {
  results: StepResult[];
  /** failure は、loop や workflow の中の llm で失敗したときも外へ伝える */
  error?: { stepId: string; message: string; failure?: LlmFailure };
  /** filter で止まったステップ */
  stoppedBy?: string;
};
