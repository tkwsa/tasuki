import type { ParseResult, Workflow } from "./schema.ts";

/** 画面と文に出すときの長さ（git の短い表記と同じ） */
const SHORT_LENGTH = 7;

/**
 * 定義（YAML）の版。中身だけで決まり、`git hash-object <ファイル>` と同じ値になる。
 * そのため `git log --find-object=<版>` で、その版が入ったコミットを探せる。
 * 改行は LF に揃える（git の autocrlf や、画面のエディタで変わっても同じ版にする）
 */
export async function definitionVersion(source: string): Promise<string> {
  const body = new TextEncoder().encode(source.replaceAll("\r\n", "\n"));
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(head.length + body.length);
  bytes.set(head);
  bytes.set(body, head.length);
  // 安全のためではなく見分けるためのハッシュなので、git と同じ SHA-1 でよい
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return Array.from(digest, function (byte) {
    return byte.toString(16).padStart(2, "0");
  }).join("");
}

export function shortVersion(version: string): string {
  return version.slice(0, SHORT_LENGTH);
}

/** 読めた定義に、その版を付ける */
export async function withVersion(parsed: ParseResult, source: string): Promise<ParseResult> {
  return parsed.ok
    ? { ok: true, workflow: { ...parsed.workflow, version: await definitionVersion(source) } }
    : parsed;
}

/** 積むときに見た版。Job に入れて、動かすときの版と比べる */
export function queuedVersion({ version }: Workflow): { version?: string } {
  return version === undefined ? {} : { version };
}
