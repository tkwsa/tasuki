import type { RunHistory } from "@tasuki/core/workflow/history.ts";
import type { Runner } from "@tasuki/core/workflow/runner.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";

/** 登録中の定期実行（どこで動かしているかは問わない） */
export type ScheduledJob = { workflowId: string; nextRun: Date | null };

/** 画面の言語 */
export type Locale = "ja" | "en";

export type UiRoutesDeps = {
  store: Pick<WorkflowStore, "list" | "get" | "create" | "update">;
  history: RunHistory;
  /** テスト実行に使う。null なら画面にテスト実行を出さず、API でも断る */
  run: Runner | null;
  jobs: () => ScheduledJob[];
  /** 画面を出す時点で Slack につながっているか（接続は画面の起動を待たずに進む）。分からなければ null */
  slackConnected: () => boolean | null;
  /** 画面の言語。省略時は日本語 */
  locale?: Locale;
  /** 編集画面に出す、テスト実行で何が実際に起きるかの説明。省略時はサーバーでの動き */
  testRunNote?: string;
  /** テスト実行が外部（http・llm）を実際に呼びうるか。省略時は true。デモのように作り物だけなら false */
  externalCalls?: boolean;
  /**
   * 読み取り専用にする。定義の作成・保存を受け付けず、テスト実行は保存されている定義で動かす
   * （送られた定義で動かすと、画面から任意の定義を実行できてしまうため）
   */
  readOnly?: boolean;
};
