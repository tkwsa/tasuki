import type { Approval, ApprovalKey } from "../approval-message.ts";
import type { JsonObject, Workflow } from "../schema.ts";
import type { Durable } from "./durable.ts";
import type { HttpPolicy } from "./http-policy.ts";
import type { LlmClient } from "./llm-client.ts";

/** blocks があれば画面にはそれが出て、text は通知などに使われる */
export type SlackMessage = {
  channel: string;
  text: string;
  threadTs?: string | undefined;
  blocks?: JsonObject[];
};

export type SlackUpdate = { channel: string; ts: string; text: string; blocks: JsonObject[] };

export type PostedMessage = { channel: string; ts: string; dryRun?: true };

export interface SlackPoster {
  postMessage(message: SlackMessage): Promise<PostedMessage>;
  /** 投稿を書き換える */
  updateMessage?(update: SlackUpdate): Promise<void>;
}

/** 投稿せずに投稿内容だけを返す。テスト実行で使う */
export const dryRunSlack: SlackPoster = {
  async postMessage({ channel }) {
    return { channel, ts: "", dryRun: true };
  },
};

/** 人が承認するのを待つ。期限が過ぎたら null を返す */
export type Approvals = {
  wait: (key: ApprovalKey, timeoutMs: number) => Promise<Approval | null>;
};

/** 待たずに、承認されたことにする。テスト実行で使う */
export const dryRunApprovals: Approvals = {
  async wait() {
    return { decision: "approved", user: "U0123456789" };
  },
};

/** dry-run なら実際には待たない */
export type Sleep = (ms: number) => Promise<{ dryRun?: true }>;

export const realSleep: Sleep = function (ms) {
  return new Promise(function (done) {
    setTimeout(function () {
      return done({});
    }, ms);
  });
};

/** 待たずに終える。テスト実行で使う */
export const dryRunSleep: Sleep = async function () {
  return { dryRun: true };
};

export type EngineDeps = {
  /** Slack 未設定なら null。そのとき slack.post は失敗する */
  slack: SlackPoster | null;
  fetch: typeof fetch;
  httpTimeoutMs?: number;
  /** http ステップの宛先と応答の大きさの制限 */
  http?: HttpPolicy;
  /** テンプレートから `{{ env.NAME }}` で引ける値。実行結果には伏せ字で残す */
  env?: Record<string, string>;
  /** 省略時は llm ステップが失敗する */
  llm?: LlmClient;
  /** 1 回の実行で llm を呼べる回数（loop の中も数える）。省略時は DEFAULT_LLM_MAX_CALLS_PER_RUN */
  llmMaxCallsPerRun?: number;
  /** 1 回の実行の llm で使えるトークン（入力の見積もりと出力の合計）。省略時は上限なし */
  llmMaxTokensPerRun?: number;
  /** approval ステップの返事の待ち方。省略時は approval ステップが失敗する */
  approvals?: Approvals;
  /** 省略時は実際に待つ */
  sleep?: Sleep;
  /** true なら GET 以外の http を（sendInTest のステップを除いて）送らない。テスト実行で使う */
  dryRunWrites?: boolean;
  /** true なら http と llm も外に出さず、模擬の出力にする（sendInTest より優先する） */
  simulate?: boolean;
  /** workflow ステップが呼ぶ定義を id で引く（無い・不正なら null）。省略時は workflow ステップが失敗する */
  workflows?: (id: string) => Promise<Workflow | null>;
  /** datetime ステップの「今」。省略時は実際の時刻 */
  now?: () => Date;
  /** あれば、途中で切れた実行を続きから動かせるように、ステップの結果を残しながら動かす */
  durable?: Durable;
};
