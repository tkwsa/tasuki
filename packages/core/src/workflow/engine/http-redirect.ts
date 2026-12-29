import { type AllowedHost, assertAllowed } from "./http-policy.ts";

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
// 別のオリジンへ移るときに外すヘッダー（fetch の既定と同じ）
const PER_ORIGIN = new Set(["authorization", "cookie", "host", "proxy-authorization"]);

/** Location をそのままの UTF-8 で送るサーバーもある。ヘッダーは 1 バイト 1 文字で読まれるので戻す（fetch の既定と同じ） */
function decodeLocation(location: string): string {
  const codes = Array.from(location, function code(char) {
    return char.charCodeAt(0);
  });
  const isBytes = codes.every(function oneByte(code) {
    return code <= 0xff;
  });
  return isBytes ? new TextDecoder().decode(Uint8Array.from(codes)) : location;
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
      (from.origin !== to.origin && PER_ORIGIN.has(name))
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
    assertAllowed(url, allowed);
    const response = await send(url.href, { ...request, signal, redirect: "manual" });
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || location === null) {
      return response;
    }
    await response.body?.cancel();
    const next = new URL(decodeLocation(location), url);
    request = redirected(request, response.status, url, next);
    url = next;
  }
  throw new Error(`リダイレクトが ${MAX_REDIRECTS} 回を超えた`);
}
