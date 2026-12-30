const TIMEOUT_MS = 10_000;
// 一時的な失敗は、間を空けてやり直す
const RETRY_DELAYS_MS = [200, 800];
const RETRYABLE = new Set(["ABORTED", "RESOURCE_EXHAUSTED"]);

export type ApiResult = { ok: true; body: object } | { ok: false; status: string; error: Error };

async function once(
  send: typeof fetch,
  url: string,
  init: () => Promise<RequestInit>,
): Promise<ApiResult & { retry: boolean }> {
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const response = await send(url, { ...(await init()), signal });
    const text = await response.text();
    if (response.ok) {
      return { ok: true, body: JSON.parse(text) as object, retry: false };
    }
    // 応答にはドキュメントの中身が入らないので、理由をそのまま出す
    const error = new Error(`Firestore が ${response.status} を返した: ${text.slice(0, 500)}`);
    const status = /"status":\s*"([A-Z_]+)"/.exec(text)?.[1] ?? "";
    return { ok: false, status, error, retry: response.status >= 500 || RETRYABLE.has(status) };
  } catch (caught) {
    const error = new Error(`Firestore に届かない: ${(caught as Error).message}`);
    return { ok: false, status: "", error, retry: true };
  }
}

/** 送って応答を読む。書けたのに応答が届かず、もう一度送ることもある（書く側は条件を付けて重なりを見分ける） */
export async function requestWithRetry(
  send: typeof fetch,
  url: string,
  init: () => Promise<RequestInit>,
): Promise<ApiResult> {
  for (const delay of RETRY_DELAYS_MS) {
    const { retry, ...result } = await once(send, url, init);
    if (!retry) {
      return result;
    }
    await new Promise(function wait(done) {
      setTimeout(done, delay);
    });
  }
  return once(send, url, init);
}
