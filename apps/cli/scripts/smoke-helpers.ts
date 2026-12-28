// smoke-cli.ts と smoke-cloudflare.ts で使う共通の手順
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CLI = join(import.meta.dirname, "..");
const START_TIMEOUT_MS = 20_000;

export async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address !== null && typeof address === "object");
  server.close();
  await once(server, "close");
  return address.port;
}

async function waitFor(url: string): Promise<Response> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const response = await fetch(url).catch(function notYet() {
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

/** pnpm <script> を動かし、url が開いたら use を呼んで止める。開く前に終わったら失敗にする */
export async function withServer(
  dir: string,
  script: string,
  url: string,
  use: (first: Response) => Promise<void>,
): Promise<void> {
  const { PATH, HOME } = process.env;
  const env = { PATH, HOME, WRANGLER_SEND_METRICS: "false" };
  const child = spawn("pnpm", [script], { cwd: dir, detached: true, stdio: "inherit", env });
  const exited = once(child, "exit");
  const early = exited.then(function fail(): never {
    throw new Error(`pnpm ${script} が開く前に終わった（コード ${child.exitCode}）`);
  });
  try {
    await use(await Promise.race([waitFor(url), early]));
  } finally {
    await stop(child, exited);
  }
}
