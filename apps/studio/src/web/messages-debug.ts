import type { RunCause } from "@tasuki/core/workflow/engine.ts";

/** テストとデバッグ（このステップだけ試す・ここまで実行・固定した出力・実行の途中経過）の文言 */
export type DebugMessages = {
  /** テスト実行もできない、見るだけの画面の説明 */
  viewOnlyNote: string;
  /** 定義や履歴を読めなかった（ログインが切れたときもここに来る） */
  loadFailed: string;
  /** ステップの失敗ではない理由で失敗した実行の、その理由 */
  runCause: Record<RunCause, string>;
  /** 新しく作れない画面で、一覧から選ぶよう促す文 */
  pickWorkflowOnly: string;
  /** 狭い画面で一覧に戻るリンク */
  backToList: string;
  /** 狭い画面でステップの設定を閉じるボタン */
  closeInspector: string;
  debugTitle: string;
  testStep: string;
  runUntil: string;
  pinnedOutput: string;
  pinLast: string;
  unpin: string;
  pinHint: string;
  pinnedMark: string;
  liveTitle: string;
  llmReply: string;
  elapsed: (seconds: number) => string;
  tokens: (input: number, output: number) => string;
};

export const DEBUG_MESSAGES: Record<"ja" | "en", DebugMessages> = {
  ja: {
    loadFailed:
      "読み込めなかった。ページを再読み込みしてほしい（ログインが切れていることがある）。",
    runCause: {
      interrupted: "途中で切れた",
      "missing-definition": "定義が無い",
      "version-mismatch": "定義が変わった",
      cancelled: "途中で止めた",
      "unknown-outcome": "済んだか不明",
    },
    viewOnlyNote: "見るだけの画面。定義の変更はリポジトリ（PR）で行う。",
    pickWorkflowOnly: "左の一覧からワークフローを選ぶ",
    backToList: "一覧",
    closeInspector: "設定を閉じる",
    debugTitle: "テスト",
    testStep: "このステップだけ試す",
    runUntil: "ここまで実行",
    pinnedOutput: "固定した出力（JSON）",
    pinLast: "最後の実行の出力を固定",
    unpin: "固定を外す",
    pinHint:
      "固定した出力は、テスト実行でこのステップを動かす代わりに使う（外部 API の結果を手で書けばモックになる）。このブラウザにだけ保存する。「このステップだけ試す」は、前のステップに最後の実行の出力を使う。外部を呼ばない実行の出力は、固定できず、「実際に呼ぶ」でも使わない。最後の実行の出力は env の値を *** に伏せたものなので、それを使うと本番と結果が変わることがある",
    pinnedMark: "固定",
    liveTitle: "実行の途中経過",
    llmReply: "LLM の返答",
    elapsed: function (seconds) {
      return `${seconds.toFixed(1)} 秒`;
    },
    tokens: function (input, output) {
      return `入力 ${input} / 出力 ${output} トークン`;
    },
  },
  en: {
    loadFailed: "Couldn't load this. Reload the page (you may have been signed out).",
    runCause: {
      interrupted: "Interrupted",
      "missing-definition": "No definition",
      "version-mismatch": "Definition changed",
      cancelled: "Cancelled",
      "unknown-outcome": "Outcome unknown",
    },
    viewOnlyNote: "This UI is view-only. Change definitions in the repository (by pull request).",
    pickWorkflowOnly: "Pick a workflow on the left",
    backToList: "Workflows",
    closeInspector: "Close settings",
    debugTitle: "Test",
    testStep: "Test this step",
    runUntil: "Run until here",
    pinnedOutput: "Pinned output (JSON)",
    pinLast: "Pin the last run's output",
    unpin: "Unpin",
    pinHint:
      "A pinned output is used instead of running this step in test runs (write an external API's result by hand to mock it). It is saved only in this browser. \"Test this step\" uses the last run's outputs for the steps before it. Outputs from a run without external calls can't be pinned and aren't used with real calls. The last run's outputs have env values masked as ***, so using them can give results that differ from a live run",
    pinnedMark: "Pinned",
    liveTitle: "Run in progress",
    llmReply: "LLM reply",
    elapsed: function (seconds) {
      return `${seconds.toFixed(1)} s`;
    },
    tokens: function (input, output) {
      return `${input} in / ${output} out tokens`;
    },
  },
};
