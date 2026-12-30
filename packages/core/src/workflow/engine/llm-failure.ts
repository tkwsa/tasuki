/**
 * llm ステップが失敗した理由。ログと履歴で、上限で止めたのか API の失敗なのかを見分けるために残す。
 * calls / tokens: 1 回の実行の上限 / wait: 枠が空くのを待ちきれなかった / budget: 1 日の推定予算 /
 * limit-unavailable: 共有の上限を確かめられなかった / api: 呼んだが失敗した
 */
export type LlmFailure =
  "llm-calls" | "llm-tokens" | "llm-wait" | "llm-budget" | "llm-limit-unavailable" | "llm-api";

/** 上限のために、モデルを呼ばずに止めた */
export class LlmLimitError extends Error {
  readonly failure: LlmFailure;

  constructor(failure: LlmFailure, message: string) {
    super(message);
    this.failure = failure;
  }
}

// 本文のほかに、メッセージの形に付く分
const MESSAGE_TOKENS = 50;

/**
 * 1 回の試行で使いうる入力トークンの、多めの見積もり。トークンは 1 バイトより細かくならないとみなす
 * （英文では実際の 4 倍ほど、日本語では 2〜3 倍ほどになる）
 */
export function estimateInputTokens(request: { system?: string; prompt: string }): number {
  return new TextEncoder().encode(request.prompt + (request.system ?? "")).length + MESSAGE_TOKENS;
}
