import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import type { StudioApi } from "./api-client.ts";
import type { Messages } from "./messages.ts";

export type WorkspaceProps = {
  api: StudioApi;
  t: Messages;
  /** null なら新しいワークフロー */
  id: string | null;
  source: string;
  /** 開いた時点でサーバーが返した定義のエラー（ファイル名と id の食い違いなど） */
  initialErrors: string[];
  initialRun: RunResult | null;
  readOnly: boolean;
  /** テスト実行ができるか。できなければ、入力やボタンも出さない */
  canTest: boolean;
  /** テスト実行が外部を実際に呼びうるか。false なら切り替えを出さない */
  externalCalls: boolean;
  /** 保存できたとき（新規なら作った id へ移る） */
  onSaved: (id: string) => void;
};
