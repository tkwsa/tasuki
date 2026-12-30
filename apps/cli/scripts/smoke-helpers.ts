// smoke-cli.ts と smoke-cloudflare.ts で使う共通の手順
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { freePort } from "./smoke-port.ts";

const CLI = join(import.meta.dirname, "..");
const START_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_STARTS = 3;

/** 開く前に終わった。ポートを取られたときもこうなる */
class EndedEarly extends Error {}

async function waitFor(url: string): Promise<Response> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    // ポートを取った相手が応答しなくても、待ち続けない
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const response = await fetch(url, { signal }).catch(function notYet() {
      return null;
    });
    if (response !== null) {
      return response;
    }
    await sleep(100);
  }
  throw new Error(`${url} が開かない`);
}

/** リポの外の空のフォルダに tgz を置いて使い、終わったら消す */
export async function withTarball(
  use: (dir: string, tarball: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "tasuki-cli-"));
  try {
    const tarball = join(dir, "tasuki.tgz");
    execFileSync("pnpm", ["pack", "--out", tarball], { cwd: CLI, stdio: "inherit" });
    await use(dir, tarball);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function stop(child: ChildProcess, exited: Promise<unknown>): Promise<void> {
  if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
    process.kill(-child.pid, "SIGTERM");
  }
  await exited;
}

type Server = {
  dir: string;
  script: string;
  /** 使うポートを設定に書く。書かなくても、環境変数 SMOKE_PORT で渡る */
  prepare?: (port: number) => Promise<void>;
};

async function runServer(
  { dir, script }: Server,
  port: number,
  use: (base: string, first: Response) => Promise<void>,
): Promise<void> {
  const { PATH, HOME } = process.env;
  const env = { PATH, HOME, WRANGLER_SEND_METRICS: "false", SMOKE_PORT: String(port) };
  const child = spawn("pnpm", [script], { cwd: dir, detached: true, stdio: "inherit", env });
  const exited = once(child, "exit");
  const early = exited.then(function fail(): never {
    throw new EndedEarly(`pnpm ${script} が開く前に終わった（コード ${child.exitCode}）`);
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    const first = await Promise.race([waitFor(base), early]);
    await use(base, first);
  } finally {
    await stop(child, exited);
  }
}

/**
 * pnpm <script> を動かし、開いたら use を呼んで止める。空きを確かめてから使うまでにポートを取られることが
 * あるので、開く前に終わったら、別のポートでやり直す。use の中の失敗はやり直さない
 */
export async function withServer(
  server: Server,
  use: (base: string, first: Response) => Promise<void>,
): Promise<void> {
  for (let start = 1; ; start += 1) {
    const port = await freePort();
    await server.prepare?.(port);
    try {
      await runServer(server, port, use);
      return;
    } catch (error) {
      if (!(error instanceof EndedEarly) || start === MAX_STARTS) {
        throw error;
      }
      console.warn(`[smoke] ${error.message}。別のポートでやり直す`);
    }
  }
}
