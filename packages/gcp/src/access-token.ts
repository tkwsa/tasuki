const TIMEOUT_MS = 10_000;
const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

/**
 * Cloud Run などのメタデータサーバーからアクセストークンを取る。切れる 1 分前までは使い回し、
 * 取りに行っている途中に来た呼び出しは同じ結果を待つ（同時に積んでもメタデータサーバーは 1 回だけ）
 */
export function metadataAccessToken(send: typeof fetch): () => Promise<string> {
  let cached: { token: string; expiresAt: number } | null = null;
  let pending: Promise<string> | null = null;
  async function fetchToken(): Promise<string> {
    const response = await send(METADATA_TOKEN_URL, {
      headers: { "metadata-flavor": "Google" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`アクセストークンを取れなかった（${response.status}）`);
    }
    const body = (await response.json()) as { access_token: string; expires_in: number };
    cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return cached.token;
  }
  return function accessToken() {
    if (cached !== null && Date.now() < cached.expiresAt - 60_000) {
      return Promise.resolve(cached.token);
    }
    pending ??= fetchToken().finally(function clear() {
      pending = null;
    });
    return pending;
  };
}
