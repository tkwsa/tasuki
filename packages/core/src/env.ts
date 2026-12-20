// 起動時の設定と、そのために読む環境変数。書き間違いは起動を止めて知らせる
import { resolve } from "node:path";

export const WORKFLOWS_DIR = resolve(process.env.WORKFLOWS_DIR ?? "workflows");

// 停止の合図から実行中のワークフローを待つ時間（Cloud Run は SIGTERM から 10 秒で強制終了する）
export const SHUTDOWN_GRACE_MS = 8000;

/** 未設定なら undefined（使う側の既定値になる）。正の整数でなければ起動を止める（上限の書き間違いで青天井にしない） */
export function positiveIntEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw === "") {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} は正の整数にする（${raw}）`);
  }
  return value;
}

/** 未設定なら false。true / false 以外は起動を止める（書き間違いで編集できる画面にしない） */
export function booleanEnv(name: string): boolean {
  const raw = process.env[name] ?? "";
  if (raw === "" || raw === "false") {
    return false;
  }
  if (raw === "true") {
    return true;
  }
  throw new Error(`${name} は true か false にする（${raw}）`);
}

// ワークフローから引ける環境変数。Slack のトークンなどを引けないよう、接頭辞で絞る
const WORKFLOW_ENV_PREFIX = "WF_";

/** ワークフローのテンプレートから `{{ env.NAME }}` で引ける環境変数 */
export function workflowEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(function ([key, value]) {
      return key.startsWith(WORKFLOW_ENV_PREFIX) && value !== undefined ? [[key, value]] : [];
    }),
  );
}

/** ポート番号の環境変数。未設定なら fallback、ポート番号でなければ起動を止める */
export function portEnv(name: string, fallback: number): number;
export function portEnv(name: string): number | undefined;
export function portEnv(name: string, fallback?: number): number | undefined {
  const value = positiveIntEnv(name) ?? fallback;
  if (value !== undefined && value > 65_535) {
    throw new Error(`${name} はポート番号にする（${value}）`);
  }
  return value;
}

/** 開くポートが重なっていないか。重なれば起動を止める（片方の受け口が開かないまま動かさない） */
export function assertDistinctPorts(ports: Record<string, number | undefined>): void {
  const seen = new Map<number, string>();
  for (const [name, port] of Object.entries(ports)) {
    if (port === undefined) {
      continue;
    }
    const other = seen.get(port);
    if (other !== undefined) {
      throw new Error(`${name}（${port}）は ${other} と別のポートにする`);
    }
    seen.set(port, name);
  }
}

/** 停止の合図で stop を呼んで終わる。stop が猶予を過ぎても終わらなければ打ち切る */
export function onShutdown(stop: () => Promise<void>): void {
  async function shutdown(): Promise<void> {
    const timer = setTimeout(function giveUp() {
      process.exit(1);
    }, SHUTDOWN_GRACE_MS + 1000);
    try {
      await stop();
    } catch (error) {
      console.error("[shutdown] 止める途中で失敗した:", error);
    } finally {
      clearTimeout(timer);
    }
    process.exit(0);
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
