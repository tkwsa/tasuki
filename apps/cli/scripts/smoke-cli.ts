// tgz にしたパッケージをリポの外の空のフォルダに入れ、起動して画面と定義が読めるかを確かめる
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withServer, withTarball } from "./smoke-helpers.ts";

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

/** 画面と同じ API で定義を書き換え、保存されて読み直した定義をテスト実行する */
async function editAndTest(dir: string, base: string, text: string): Promise<void> {
  async function send(method: string, path: string, body: object): Promise<Response> {
    const headers = { "content-type": "application/json" };
    return fetch(base + path, { method, headers, body: JSON.stringify(body) });
  }
  const edited = WORKFLOW.replace("text: ok", `text: ${text}`);
  assert.equal((await send("PUT", "/api/workflows/smoke", { source: edited })).status, 200);
  assert.equal(await readFile(join(dir, "workflows", "smoke.yaml"), "utf8"), edited);
  const { source } = await (await fetch(`${base}/api/workflows/smoke`)).json();
  assert.equal(source, edited);
  const run = await (await send("POST", "/api/test", { id: "smoke", source })).json();
  assert.equal(run.status, "succeeded");
  assert.deepEqual(run.steps[0].output, { text });
}

/** .env のポートで起動し、画面・画面のファイル・置いた定義が返り、編集とテスト実行ができることを確かめてから止める */
async function check(dir: string, command: "dev" | "start"): Promise<void> {
  function prepare(port: number): Promise<void> {
    return writeFile(join(dir, ".env"), `PORT=${port}\nRUNS_DB=memory\n`);
  }
  await withServer({ dir, script: command, prepare }, async function (base, first) {
    assert.equal(first.status, 200);
    assert.equal((await fetch(`${base}/studio/studio.js`)).status, 200);
    for (const file of ["studio.css", "favicon.ico", "favicon.svg", "apple-touch-icon.png"]) {
      assert.equal((await fetch(`${base}/studio/${file}`)).status, 200, file);
    }
    assert.match(await (await fetch(`${base}/api/workflows/smoke`)).text(), /Smoke/);
    assert.match(await (await fetch(`${base}/api/workflows/hello`)).text(), /"ok":true/);
    // 前の回の結果で通らないよう、回ごとに違う文にする
    await editAndTest(dir, base, `edited-${command}`);
  });
  console.info(`[smoke] tasuki ${command} は動いた`);
}

await withTarball(async function (dir, tarball) {
  const scripts = { init: "tasuki init" };
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, scripts }));
  execFileSync("pnpm", ["add", tarball], { cwd: dir, stdio: "inherit" });
  // init で置いたものだけで動くことを確かめる。もう一度動かしても何も変えない
  execFileSync("pnpm", ["run", "init"], { cwd: dir, stdio: "inherit" });
  const manifest = await readFile(join(dir, "package.json"), "utf8");
  execFileSync("pnpm", ["run", "init"], { cwd: dir, stdio: "inherit" });
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), manifest);
  await writeFile(join(dir, "workflows", "smoke.yaml"), WORKFLOW);
  await check(dir, "start");
  await check(dir, "dev");
});
