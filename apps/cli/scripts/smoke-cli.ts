// tgz にしたパッケージをリポの外の空のフォルダに入れ、起動して画面と定義が読めるかを確かめる
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { freePort, withServer, withTarball } from "./smoke-helpers.ts";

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

/** .env のポートで起動し、画面・画面のファイル・置いた定義が返ることを確かめてから止める */
async function check(dir: string, command: "dev" | "start"): Promise<void> {
  const base = `http://127.0.0.1:${await freePort()}`;
  await writeFile(join(dir, ".env"), `PORT=${new URL(base).port}\nRUNS_DB=memory\n`);
  await withServer(dir, command, base, async function (first) {
    assert.equal(first.status, 200);
    assert.equal((await fetch(`${base}/studio/studio.js`)).status, 200);
    assert.equal((await fetch(`${base}/studio/studio.css`)).status, 200);
    assert.match(await (await fetch(`${base}/api/workflows/smoke`)).text(), /Smoke/);
  });
  console.info(`[smoke] tasuki ${command} は動いた`);
}

await withTarball(async function (dir, tarball) {
  const scripts = { dev: "tasuki dev", start: "tasuki start" };
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, scripts }));
  execFileSync("pnpm", ["add", tarball], { cwd: dir, stdio: "inherit" });
  await mkdir(join(dir, "workflows"));
  await writeFile(join(dir, "workflows", "smoke.yaml"), WORKFLOW);
  await check(dir, "start");
  await check(dir, "dev");
});
