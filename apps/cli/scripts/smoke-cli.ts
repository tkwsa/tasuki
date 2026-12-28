// tgz にしたパッケージをリポの外の空のフォルダに入れ、起動して画面と定義が読めるかを確かめる
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CLI = join(import.meta.dirname, "..");
const START_TIMEOUT_MS = 20_000;

const WORKFLOW = `id: smoke
name: Smoke
trigger:
  type: command
  command: /smoke
steps:
  - id: text
    type: template
    text: ok
`;

async function freePort(): Promise<number> {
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

/** .env のポートで起動し、画面・画面のファイル・置いた定義が返ることを確かめてから止める */
async function check(dir: string, command: "dev" | "start"): Promise<void> {
  const port = await freePort();
  await writeFile(join(dir, ".env"), `PORT=${port}\nRUNS_DB=memory\n`);
  const { PATH, HOME } = process.env;
  const child = spawn("pnpm", [command], {
    cwd: dir,
    detached: true,
    stdio: "inherit",
    env: { PATH, HOME },
  });
  assert(child.pid !== undefined);
  const exited = once(child, "exit");
  try {
    const base = `http://127.0.0.1:${port}`;
    const early = exited.then(function fail(): never {
      throw new Error(`tasuki ${command} が開く前に終わった（コード ${child.exitCode}）`);
    });
    assert.equal((await Promise.race([waitFor(base), early])).status, 200);
    assert.equal((await fetch(`${base}/studio/studio.js`)).status, 200);
    assert.equal((await fetch(`${base}/studio/studio.css`)).status, 200);
    assert.match(await (await fetch(`${base}/api/workflows/smoke`)).text(), /Smoke/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      process.kill(-child.pid, "SIGTERM");
    }
    await exited;
  }
  console.info(`[smoke] tasuki ${command} は動いた`);
}

const dir = await mkdtemp(join(tmpdir(), "tasuki-cli-"));
try {
  const tarball = join(dir, "tasuki.tgz");
  execFileSync("pnpm", ["pack", "--out", tarball], { cwd: CLI, stdio: "inherit" });
  const scripts = { dev: "tasuki dev", start: "tasuki start" };
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, scripts }));
  execFileSync("pnpm", ["add", tarball], { cwd: dir, stdio: "inherit" });
  await mkdir(join(dir, "workflows"));
  await writeFile(join(dir, "workflows", "smoke.yaml"), WORKFLOW);
  await check(dir, "start");
  await check(dir, "dev");
} finally {
  await rm(dir, { recursive: true, force: true });
}
