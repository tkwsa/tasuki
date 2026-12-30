import type { Messages } from "./messages.ts";
import { CHECK_MESSAGES } from "./messages-check.ts";
import { DEBUG_MESSAGES } from "./messages-debug.ts";
import { EDIT_MESSAGES } from "./messages-edit.ts";
import { GRAPH_MESSAGES } from "./messages-graph.ts";
import { TEST_MODE_MESSAGES } from "./messages-test-mode.ts";
import { VERSION_MESSAGES } from "./messages-version.ts";

/** 新規作成画面に最初から入れておく定義 */
const NEW_WORKFLOW_SOURCE = `id: my-workflow
name: 新しいワークフロー
description: hello に返事をする
trigger:
  type: message
  pattern: hello
steps:
  - id: reply
    type: slack.post
    text: "<@{{ trigger.user }}> こんにちは"
    thread: true
`;

export const ja: Messages = {
  ...EDIT_MESSAGES.ja,
  ...CHECK_MESSAGES.ja,
  ...GRAPH_MESSAGES.ja,
  ...DEBUG_MESSAGES.ja,
  ...TEST_MODE_MESSAGES.ja,
  ...VERSION_MESSAGES.ja,
  lang: "ja",
  dateLocale: "ja-JP",
  slackStatus(connected) {
    return `Slack: ${connected ? "接続中" : "未接続（画面とテスト実行のみ）"}`;
  },
  command(command) {
    return `コマンド ${command}`;
  },
  message(pattern) {
    return `メッセージ /${pattern}/`;
  },
  mention(pattern) {
    return pattern === undefined ? "メンション" : `メンション /${pattern}/`;
  },
  schedule(cron, timezone) {
    return `定期実行 ${cron}${timezone === undefined ? "" : ` (${timezone})`}`;
  },
  webhook(provider, events) {
    return `Webhook（${provider}）${events === undefined ? "" : ` ${events.join(" / ")}`}`;
  },
  and: " かつ ",
  or: " または ",
  triggerChannel: "（トリガーのチャンネル）",
  replyInThread: "トリガーのスレッドに返信",
  filterCondition: "通す条件",
  iterations(count) {
    return `要素ごとの結果（${count} 件）`;
  },
  iterationIndex(index) {
    return `${index} 件目`;
  },
  calls(count) {
    return `呼んだワークフローの結果（${count} ステップ）`;
  },
  now: "（今）",
  listItem: "（要素そのもの）",
  runMode(mode) {
    return mode === "test" ? "テスト（Slack へ投稿せず、GET 以外の http は送らない）" : "本番";
  },
  stoppedBy(stepId) {
    return `${stepId} で止まった`;
  },
  skipCause(cause) {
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
  },
  triggerInput: "トリガー入力",
  nextRun(time) {
    return `次回 ${time}`;
  },
  workflows: "ワークフロー",
  newWorkflow: "新しいワークフロー",
  readOnlyNote:
    "読み取り専用の画面。定義の変更はリポジトリ（PR）で行う。テスト実行で変えられるのはトリガー入力だけ。",
  recentRuns: "直近の実行",
  definition: "定義（YAML）",
  testInput: "テスト用のトリガー入力（JSON）",
  create: "作成",
  save: "保存",
  testRun: "テスト実行",
  notFound: "見つからない",
  saved: "保存した",
  payloadNotObject: "トリガー入力は JSON のオブジェクトにする",
  invalidDefinition: "定義エラー",
  testResult: "テスト結果",
  running: "実行中…",
  unsaved: "未保存の変更あり",
  valid: "正しい定義",
  pickWorkflow: "左の一覧からワークフローを選ぶか、新しく作る",
  requestFailed(status) {
    return `サーバーへの依頼に失敗した（${status}）`;
  },
  newWorkflowSource: NEW_WORKFLOW_SOURCE,
};
