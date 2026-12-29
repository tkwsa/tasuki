import { type Redact, redactor } from "./workflow/engine/redact.ts";

export type LogFormat = "text" | "json";
type Level = "info" | "warn" | "error";
type Fields = Record<string, string | number | boolean | undefined>;

// Cloud Logging が重さとして読む名前。Cloudflare Workers Logs でも同じ列で絞れる
const SEVERITY: Record<Level, string> = { info: "INFO", warn: "WARNING", error: "ERROR" };
// 外の API のエラー文などが長くても、ログを埋めない
const MAX_TEXT = 500;
// 探すときの鍵。伏せ字の誤爆で引けなくならないよう、そのまま出す（秘密の値は入らない）
const KEYS = new Set(["jobId", "runId", "workflowId", "source", "mode", "status", "cause"]);

let format: LogFormat = "text";
let redact: Redact = redactor({});

/** ログの形と、伏せ字にする値（名前 → 値）を決める。呼ばなければ手元向けの文で、伏せ字なし */
export function configureLogs(next: LogFormat, secrets: Record<string, string>): void {
  format = next;
  redact = redactor(secrets);
}

/**
 * 出来事を 1 行で残す。jobId（受け口・キュー）と runId（実行・履歴）は同じ値なので、受けてから終わるまでを 1 つの id で追える。
 * トリガーの入力やステップの入出力は渡さない（Slack の投稿や外の API の応答が入るため）。
 * エラーの文には、テンプレートで埋めた値が入ることがある
 */
export function logEvent(level: Level, event: string, fields: Fields): void {
  const entries = Object.entries(fields).flatMap(function ([key, value]) {
    if (value === undefined) {
      return [];
    }
    const text = typeof value === "string" && !KEYS.has(key);
    return [[key, text ? redact(value).slice(0, MAX_TEXT) : value] as const];
  });
  if (format === "json") {
    const line = { severity: SEVERITY[level], event, ...Object.fromEntries(entries) };
    console[level](JSON.stringify(line));
    return;
  }
  const line = entries.map(function ([key, value]) {
    return `${key}=${/\s/.test(String(value)) ? JSON.stringify(value) : value}`;
  });
  console[level](`[${event}] ${line.join(" ")}`);
}
