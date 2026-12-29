/** 接続してよい宛先。subdomains なら host の下のサブドメイン（host 自身は含まない） */
export type AllowedHost = { protocol: string; host: string; port: string; subdomains: boolean };

/** http ステップの制限。allowedHosts が無ければ宛先を絞らない */
export type HttpPolicy = { allowedHosts?: AllowedHost[]; maxResponseBytes?: number };

const ENTRY = /^(?:(https?):\/\/)?(\*\.)?([^\s/*:@?#]+|\[[\da-f:.]+\])(?::(\d+))?$/i;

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

/** 許可していない宛先なら投げる */
export function assertAllowed(url: URL, allowed: AllowedHost[]): void {
  if (!isAllowed(url, allowed)) {
    throw new Error(`許可していない宛先（${url.origin}）。HTTP_ALLOWED_HOSTS に足す`);
  }
}
