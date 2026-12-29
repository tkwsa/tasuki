/** 接続してよい宛先。subdomains なら host の下のサブドメイン（host 自身は含まない） */
export type AllowedHost = { protocol: string; host: string; port: string; subdomains: boolean };

/** http ステップの制限。allowedHosts が無ければ宛先を絞らない */
export type HttpPolicy = { allowedHosts?: AllowedHost[]; maxResponseBytes?: number };

const ENTRY = /^(?:(https?):\/\/)?(\*\.)?([^\s/*:@?#]+|\[[\da-f:.]+\])(?::(\d+))?$/i;
const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
// 別のオリジンへ移るときに外すヘッダー（fetch の既定と同じ）
const CREDENTIALS = new Set(["authorization", "cookie", "proxy-authorization"]);

/**
 * `api.example.com, *.example.org, http://internal:8080` のような一覧を読む。
 * 書かなければ https で、ポートは既定のもの。読めないものがあれば投げる（書き間違いで緩めない）
 */
export function parseAllowedHosts(raw: string): AllowedHost[] {
  return raw.split(",").map(function parse(part) {
    const entry = part.trim();
    const [, scheme = "https", wildcard, host, port] = ENTRY.exec(entry) ?? [];
    const origin = `${scheme.toLowerCase()}://${host}${port === undefined ? "" : `:${port}`}`;
    if (host === undefined || !URL.canParse(origin)) {
      throw new Error(`許可する宛先を読めない（${entry}）`);
    }
    // 大文字や国際化ドメイン名の書き方を、比べる URL と揃える
    const url = new URL(origin);
    return {
      protocol: url.protocol,
      host: url.hostname,
      port: url.port,
      subdomains: wildcard !== undefined,
    };
  });
}

function isAllowed(url: URL, allowed: AllowedHost[]): boolean {
  return allowed.some(function matches({ protocol, host, port, subdomains }) {
    const sameHost = subdomains ? url.hostname.endsWith(`.${host}`) : url.hostname === host;
    return sameHost && url.protocol === protocol && url.port === port;
  });
}

type Request = { method: string; headers: Record<string, string>; body: string | undefined };

/** リダイレクト先へ送り直すリクエスト。メソッドとヘッダーの扱いは fetch の既定に合わせる */
function redirected(request: Request, status: number, from: URL, to: URL): Request {
  const toGet =
    (status === 303 && request.method !== "GET") ||
    ((status === 301 || status === 302) && request.method === "POST");
  const headers = Object.entries(request.headers).filter(function keep([key]) {
    const name = key.toLowerCase();
    return !(
      (toGet && name.startsWith("content-")) ||
      (from.origin !== to.origin && CREDENTIALS.has(name))
    );
  });
  return {
    method: toGet ? "GET" : request.method,
    headers: Object.fromEntries(headers),
    body: toGet ? undefined : request.body,
  };
}

/** 許可した宛先にだけ送る。リダイレクトは 1 回ずつ宛先を確かめて追う（許可した宛先から外へ出さない） */
export async function sendAllowed(
  send: typeof fetch,
  target: string,
  first: Request,
  signal: AbortSignal,
  allowed: AllowedHost[],
): Promise<Response> {
  let url = new URL(target);
  let request = first;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!isAllowed(url, allowed)) {
      throw new Error(`許可していない宛先（${url.origin}）。HTTP_ALLOWED_HOSTS に足す`);
    }
    const response = await send(url.href, { ...request, signal, redirect: "manual" });
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || location === null) {
      return response;
    }
    await response.body?.cancel();
    const next = new URL(location, url);
    request = redirected(request, response.status, url, next);
    url = next;
  }
  throw new Error(`リダイレクトが ${MAX_REDIRECTS} 回を超えた`);
}
