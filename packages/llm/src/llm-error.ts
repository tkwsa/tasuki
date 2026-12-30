import Anthropic from "@anthropic-ai/sdk";

/** Claude API の呼び出しの失敗 */
export class LlmApiError extends Error {
  /** 費用がかかっていないと分かるか（時間切れや接続の失敗では、かかったか分からない） */
  readonly free: boolean;

  constructor(message: string, free: boolean) {
    super(message);
    this.free = free;
  }
}

function describeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "Claude API の認証に失敗した（ant auth login か ANTHROPIC_API_KEY を確かめる）";
  }
  if (error instanceof Anthropic.CredentialsError) {
    return "Claude API の認証情報が無い（ant auth login か ANTHROPIC_API_KEY を設定する）";
  }
  if (error instanceof Anthropic.APIUserAbortError) {
    return "Claude API の呼び出しを途中で止めた";
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return "Claude API が時間内に返らなかった";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Claude API のレート制限に当たった";
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude API ${error.status}: ${error.message}`;
  }
  return (error as Error).message;
}

/** 送る前に止まったか、受け付けられずに 4xx で返った。408 と 409 は、処理が始まっていたか分からない */
function isFree(error: unknown): boolean {
  if (error instanceof Anthropic.CredentialsError) {
    return true;
  }
  const status = error instanceof Anthropic.APIError ? (error.status ?? 0) : 0;
  return status >= 400 && status < 500 && status !== 408 && status !== 409;
}

export function toApiError(error: unknown): LlmApiError {
  return new LlmApiError(describeError(error), isFree(error));
}
