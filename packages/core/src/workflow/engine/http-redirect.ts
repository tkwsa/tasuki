import { nextUrl } from "./http-location.ts";
import { type AllowedHost, assertAllowed } from "./http-policy.ts";

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/**
 * 別のオリジンへ移るときに残すヘッダー。独自の認証ヘッダーの名前は数え上げられないので、
 * 外すものではなく、秘密を持たないと分かっているものだけを挙げる
 */
const SAFE_HEADERS = new Set(["accept", "accept-language", "user-agent"]);

type Request = { method: string; headers: Record<string, string>; body: string | undefined };

export type SendRules = {
  /** 送ってよい宛先。無ければ絞らない（リダイレクトの決まりは同じ） */
  allowed: AllowedHost[] | undefined;
  /** 別のオリジンへのリダイレクトも追う */
  crossOrigin: boolean;
};

function keepHeaders(request: Request, keep: (name: string) => boolean): Record<string, string> {
  return Object.fromEntries(
    Object.entries(request.headers).filter(function ([key]) {
      return keep(key.toLowerCase());
    }),
  );
}

/** 送り直すリクエスト。どのときに GET へ変えるかは fetch の既定に合わせる */
function resent(request: Request, status: number): Request {
  const toGet =
    (status === 303 && request.method !== "GET") ||
    ((status === 301 || status === 302) && request.method === "POST");
  if (!toGet) {
    return request;
  }
  const headers = keepHeaders(request, function (name) {
    return !name.startsWith("content-");
  });
  return { method: "GET", headers, body: undefined };
}

/** 別のオリジンへ移るリクエスト。秘密が入りうるヘッダーとボディは渡さず、書き込みは送り直さない */
function crossing(request: Request, from: URL, to: URL, crossOrigin: boolean): Request {
  // 署名付きの URL などもあるので、パスとクエリはエラーに出さない
  const move = `${from.origin} → ${to.origin}`;
  if (to.protocol !== "https:" && to.protocol !== from.protocol) {
    throw new Error(`https でない宛先へのリダイレクトは追わない（${move}）`);
  }
  if (!crossOrigin) {
    throw new Error(
      `別のオリジンへのリダイレクトは追わない（${move}）。url を移った先にするか、crossOriginRedirects を true にする`,
    );
  }
  if (request.method !== "GET") {
    throw new Error(
      `${request.method} は別のオリジンへ送り直さない（${move}）。移った先へ送るステップを分ける`,
    );
  }
  const headers = keepHeaders(request, function (name) {
    return SAFE_HEADERS.has(name);
  });
  return { method: "GET", headers, body: undefined };
}

/** リダイレクトを 1 回ずつ確かめながら送る。既定では同じオリジンの中だけを追う */
export async function sendChecked(
  send: typeof fetch,
  target: string,
  first: Request,
  signal: AbortSignal,
  { allowed, crossOrigin }: SendRules,
): Promise<Response> {
  if (!URL.canParse(target)) {
    throw new Error("url を URL として読めない");
  }
  let url = new URL(target);
  let request = first;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (allowed !== undefined) {
      assertAllowed(url, allowed);
    }
    const response = await send(url.href, { ...request, signal, redirect: "manual" });
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || location === null) {
      return response;
    }
    await response.body?.cancel();
    const next = nextUrl(location, url);
    request = resent(request, response.status);
    if (next.origin !== url.origin) {
      request = crossing(request, url, next, crossOrigin);
    }
    url = next;
  }
  throw new Error(`リダイレクトが ${MAX_REDIRECTS} 回を超えた`);
}
