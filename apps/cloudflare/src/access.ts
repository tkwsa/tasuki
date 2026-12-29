import { decode, verify } from "hono/jwt";

type AccessKey = JsonWebKey & { kid?: string };

// Access の鍵は約 6 週間ごとに替わる。失効した鍵を使い続けないよう、ときどき取り直す
const KEYS_TTL_MS = 60 * 60 * 1000;
// 取り直せない間も、手元の鍵で見られるようにしておく長さ
const KEYS_STALE_MS = 24 * 60 * 60 * 1000;
// 取れないときや、知らない kid を送りつけられたときも、取りに行くのはこの間隔より増やさない
const REFETCH_INTERVAL_MS = 10_000;

/** Access の鍵を取れなかった（JWT が正しいかどうかは分からない） */
export class AccessKeysError extends Error {
  override name = "AccessKeysError";
}

async function fetchKeys(url: string, send: typeof fetch): Promise<AccessKey[]> {
  try {
    const response = await send(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const { keys } = (await response.json()) as { keys?: AccessKey[] };
    if (!Array.isArray(keys)) {
      throw new Error("応答に keys が無い");
    }
    return keys;
  } catch (error) {
    throw new AccessKeysError(`${url} から鍵を取れなかった: ${(error as Error).message}`);
  }
}

/**
 * Cloudflare Access が付けた JWT（Cf-Access-Jwt-Assertion）を確かめる関数を作る。通らなければ例外。
 * teamDomain は https://<team>.cloudflareaccess.com、audience は Access のアプリの AUD タグ
 */
export function accessVerifier(
  teamDomain: string,
  audience: string,
  send: typeof fetch,
): (token: string) => Promise<void> {
  const issuer = new URL(teamDomain).origin;
  let keys: AccessKey[] = [];
  let fetchedAt = 0;
  let triedAt = 0;
  let failure: AccessKeysError | null = null;

  async function refresh(): Promise<void> {
    triedAt = Date.now();
    try {
      keys = await fetchKeys(`${issuer}/cdn-cgi/access/certs`, send);
      fetchedAt = triedAt;
      failure = null;
    } catch (error) {
      failure = error as AccessKeysError;
      console.error(`[studio] ${failure.message}`);
    }
  }

  function find(kid: string | undefined, maxAge: number): AccessKey | undefined {
    if (kid === undefined || Date.now() - fetchedAt > maxAge) {
      return undefined;
    }
    return keys.find(function (key) {
      return key.kid === kid;
    });
  }

  async function keyFor(kid: string | undefined): Promise<AccessKey> {
    if (find(kid, KEYS_TTL_MS) === undefined && Date.now() - triedAt > REFETCH_INTERVAL_MS) {
      await refresh();
    }
    const key = find(kid, KEYS_STALE_MS);
    if (key === undefined) {
      throw failure ?? new Error("署名した鍵が見つからない");
    }
    return key;
  }

  return async function verifyAccess(token) {
    const { header } = decode(token);
    const key = await keyFor((header as { kid?: string }).kid);
    // 発行した側の時計が少し進んでいるとログイン直後に弾くので、発行時刻は見ない（期限は見る）
    await verify(token, key, { alg: "RS256", iss: issuer, aud: audience, iat: false, nbf: false });
  };
}
