// smoke-cloudflare.ts で使う、定義と実行の確認
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

const RUNS_TIMEOUT_MS = 30_000;

/** 正しくない定義があれば、デプロイの前に止まる */
export async function rejectsBroken(dir: string): Promise<void> {
  const path = join(dir, "workflows", "broken.yaml");
  await writeFile(path, "id: broken\nname: broken\n");
  const result = spawnSync("pnpm", ["run", "deploy", "--dry-run"], { cwd: dir, encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /broken\.yaml: /);
  await rm(path);
}

/** 履歴が count 件になるまで待ち、余分に増えないことも確かめて、id → 結果で返す */
export async function waitForRuns(dir: string, count: number): Promise<Record<string, string>> {
  const deadline = Date.now() + RUNS_TIMEOUT_MS;
  let previous = -1;
  while (Date.now() < deadline) {
    // 待つ間も、このプロセスで受けている HTTP のサーバーが応答できるようにする
    const { stdout } = await exec("pnpm", ["--silent", "runs"], { cwd: dir }).catch(
      function notReady(error: { stdout?: string }) {
        // 履歴のテーブルは、最初の実行が終わるまで無い
        if (error.stdout?.includes("no such table") !== true) {
          throw error;
        }
        return { stdout: '[{"results": []}]' };
      },
    );
    const [{ results }] = JSON.parse(stdout) as [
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
