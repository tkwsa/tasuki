// tgz をリポの外のフォルダに入れて tasuki init --cloudflare で設定を置き、手元の Workers の環境で
// 署名付きのリクエスト → Workflows → D1 まで通ることを確かめる（Cloudflare にはつながない）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { freePort, withServer, withTarball } from "./smoke-helpers.ts";
import { slackCommand } from "./smoke-slack.ts";
import { checkStudio } from "./smoke-studio.ts";

const CLI = join(import.meta.dirname, "..");
const SECRET = "smoke-secret";
const RUNS_TIMEOUT_MS = 30_000;

function definition(id: string, trigger: string): string {
  return `id: ${id}
name: ${id}
trigger: ${trigger}
steps:
  - id: text
    type: template
    text: "got {{ trigger.text }}"
`;
}

/** 履歴が count 件になるまで待ち、余分に増えないことも確かめて、id → 結果で返す */
async function waitForRuns(dir: string, count: number): Promise<Record<string, string>> {
  const deadline = Date.now() + RUNS_TIMEOUT_MS;
  let previous = -1;
  while (Date.now() < deadline) {
    const output = execFileSync("pnpm", ["--silent", "runs"], { cwd: dir, encoding: "utf8" });
    const [{ results }] = JSON.parse(output) as [
      { results: { workflow_id: string; result: string }[] },
    ];
    if (results.length === count && previous === count) {
      return Object.fromEntries(
        results.map(function (row) {
          return [row.workflow_id, row.result];
        }),
      );
    }
    previous = results.length;
  }
  throw new Error(`実行が ${count} 件にならない（${previous} 件）`);
}

await withTarball(async function (dir, tarball) {
  const port = await freePort();
  const { devDependencies } = JSON.parse(await readFile(join(CLI, "package.json"), "utf8")) as {
    devDependencies: { wrangler: string };
  };
  const scripts = {
    init: "tasuki init --cloudflare",
    dev: `wrangler dev --port ${port}`,
    studio: `wrangler dev -c wrangler.studio.jsonc --port ${port}`,
    runs: "wrangler d1 execute tasuki --local --json --command 'SELECT workflow_id, result FROM runs'",
  };
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, scripts }));
  await writeFile(
    join(dir, "pnpm-workspace.yaml"),
    "allowBuilds:\n  esbuild: false\n  workerd: false\n  sharp: false\n",
  );
  const packages = [tarball, `wrangler@${devDependencies.wrangler}`];
  execFileSync("pnpm", ["add", ...packages], { cwd: dir, stdio: "inherit" });
  await writeFile(join(dir, ".dev.vars"), `SLACK_SIGNING_SECRET=${SECRET}\n`);
  await mkdir(join(dir, "workflows"));
  const schedule = '{ type: schedule, cron: "0 9 * * 1-5", timezone: Asia/Tokyo, channel: C1 }';
  const definitions = { command: "{ type: command, command: /smoke }", report: schedule };
  for (const [id, trigger] of Object.entries(definitions)) {
    await writeFile(join(dir, "workflows", `${id}.yaml`), definition(id, trigger));
  }
  execFileSync("pnpm", ["run", "init"], { cwd: dir, stdio: "inherit" });
  for (const script of ["deploy", "deploy:studio"]) {
    execFileSync("pnpm", ["run", script, "--dry-run"], { cwd: dir, stdio: "inherit" });
  }

  const base = `http://127.0.0.1:${port}`;
  await withServer(dir, "dev", base, async function () {
    assert.equal((await slackCommand(base, "wrong")).status, 401);
    // 同じコマンドが 2 回届いても、1 回だけ動く（2 回目も失敗とは伝えない）
    for (let sent = 0; sent < 2; sent += 1) {
      const response = await slackCommand(base, SECRET);
      assert.deepEqual([response.status, await response.text()], [200, ""]);
    }
    // 同じ分が 2 回届いても、定期実行は 1 回だけ動く
    const cron = `${base}/cdn-cgi/handler/scheduled?time=${Date.parse("2026-12-28T00:00:00Z")}`;
    assert.equal((await fetch(cron)).status, 200);
    assert.equal((await fetch(cron)).status, 200);
    const runs = await waitForRuns(dir, 2);
    assert.match(runs.command ?? "", /got hi/);
    assert.match(runs.report ?? "", /"source":"schedule"/);
  });
  await checkStudio(dir, port, 2);
  console.info("[smoke] Cloudflare Workers（手元の環境）で動いた");
});
