import { decode, verify } from "hono/jwt";

type AccessKey = JsonWebKey & { kid?: string };

// Access の鍵は約 6 週間ごとに替わる。失効した鍵を使い続けないよう、ときどき取り直す
const KEYS_TTL_MS = 60 * 60 * 1000;
// 知らない kid を送りつけられても、取り直しはこの間隔より増やさない
const REFETCH_INTERVAL_MS = 10_000;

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

  async function keyFor(kid: string | undefined): Promise<AccessKey> {
    const find = function () {
      return keys.find(function (key) {
        return key.kid !== undefined && key.kid === kid;
      });
    };
    const maxAge = find() === undefined ? REFETCH_INTERVAL_MS : KEYS_TTL_MS;
    if (Date.now() - fetchedAt > maxAge) {
      const response = await send(`${issuer}/cdn-cgi/access/certs`);
      if (!response.ok) {
        throw new Error(`Access の鍵を取れなかった（HTTP ${response.status}）`);
      }
      ({ keys } = (await response.json()) as { keys: AccessKey[] });
      fetchedAt = Date.now();
    }
    const key = find();
    if (key === undefined) {
      throw new Error("署名した鍵が見つからない");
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
