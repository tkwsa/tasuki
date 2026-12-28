// tgz と wrangler.example.jsonc をリポの外のフォルダに置き、手元の Workers の環境で
// 署名付きのリクエスト → Workflows → D1 まで通ることを確かめる（Cloudflare にはつながない）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { freePort, withServer, withTarball } from "./smoke-helpers.ts";

const CLI = join(import.meta.dirname, "..");
const SECRET = "smoke-secret";
const WORKFLOW = `id: smoke
name: Smoke
trigger:
  type: command
  command: /smoke
steps:
  - id: text
    type: template
    text: "got {{ trigger.text }}"
`;

async function slackCommand(base: string, secret: string): Promise<Response> {
  const body = new URLSearchParams({
    command: "/smoke",
    text: "hi",
    user_id: "U1",
    channel_id: "C1",
    response_url: "",
  }).toString();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
  return fetch(`${base}/slack/events`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": `v0=${digest}`,
    },
    body,
  });
}

await withTarball(async function (dir, tarball) {
  const port = await freePort();
  const { devDependencies } = JSON.parse(await readFile(join(CLI, "package.json"), "utf8")) as {
    devDependencies: { wrangler: string };
  };
  const scripts = {
    dev: `wrangler dev --port ${port}`,
    runs: "wrangler d1 execute tasuki --local --json --command 'SELECT result FROM runs'",
  };
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, scripts }));
  await writeFile(
    join(dir, "pnpm-workspace.yaml"),
    "allowBuilds:\n  esbuild: false\n  workerd: false\n  sharp: false\n",
  );
  const packages = [tarball, `wrangler@${devDependencies.wrangler}`];
  execFileSync("pnpm", ["add", ...packages], { cwd: dir, stdio: "inherit" });
  await copyFile(
    join(CLI, "..", "cloudflare", "wrangler.example.jsonc"),
    join(dir, "wrangler.jsonc"),
  );
  await writeFile(join(dir, ".dev.vars"), `SLACK_SIGNING_SECRET=${SECRET}\n`);
  await mkdir(join(dir, "workflows"));
  await writeFile(join(dir, "workflows", "smoke.yaml"), WORKFLOW);

  const base = `http://127.0.0.1:${port}`;
  await withServer(dir, "dev", base, async function () {
    assert.equal((await slackCommand(base, "wrong")).status, 401);
    assert.equal((await slackCommand(base, SECRET)).status, 200);
    // Workflows が動かし終えて D1 に書くのを待つ
    await sleep(3000);
  });
  const rows = execFileSync("pnpm", ["--silent", "runs"], { cwd: dir, encoding: "utf8" });
  assert.match(rows, /got hi/);
  assert.match(rows, /succeeded/);
  console.info("[smoke] Cloudflare Workers（手元の環境）で動いた");
});
