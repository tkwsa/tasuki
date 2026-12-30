/** Claude API の呼び出しの失敗 */
export class LlmApiError extends Error {
  /** 費用がかかっていないと分かるか（時間切れや接続の失敗では、かかったか分からない） */
  readonly free: boolean;

  constructor(message: string, free: boolean) {
    super(message);
    this.free = free;
  }
}
