import type { LlmEffort } from "../schema.ts";

export type LlmRequest = {
  model: string;
  system?: string;
  prompt: string;
  maxTokens: number;
  effort?: LlmEffort;
  /** 1 回の試行ごとのタイムアウト */
  timeoutMs: number;
  maxRetries: number;
};

export type LlmAttempt = { model: string; inputTokens: number; outputTokens: number };

export type LlmResponse = {
  text: string;
  model: string;
  stopReason: string | null;
  usage: { inputTokens: number; outputTokens: number };
  /** 断ってほかのモデルに代わった分も含めた、モデルごとの使った量。usage は答えたモデルの分だけ */
  attempts?: LlmAttempt[];
};

export interface LlmClient {
  /**
   * onText があれば、返答を少しずつ流しながら待つ（流せない client は無視してよい）。
   * signal が中止になったら、待つのをやめて失敗にする
   */
  complete(
    request: LlmRequest,
    onText?: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<LlmResponse>;
}
