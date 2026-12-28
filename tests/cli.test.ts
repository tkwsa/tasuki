import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { parseCommand } from "../apps/cli/src/command.ts";
import { watchDirectory } from "../packages/core/src/workflow/watch-directory.ts";

const ROOT = join(import.meta.dirname, "..");

type Manifest = { dependencies?: Record<string, string> };

const manifestOf = async (dir: string): Promise<Manifest> =>
  JSON.parse(await readFile(join(ROOT, dir, "package.json"), "utf8"));

describe("tasuki コマンド", () => {
  it("dev は見張り、start は見張らない", () => {
    assert.deepEqual(parseCommand(["dev"]), { kind: "run", watch: true });
    assert.deepEqual(parseCommand(["start"]), { kind: "run", watch: false });
  });

  it("引数なしは使い方を出し、知らないコマンドと余分な引数は断る", () => {
    assert.deepEqual(parseCommand([]), { kind: "help" });
    assert.deepEqual(parseCommand(["stat"]), { kind: "unknown", input: "stat" });
    assert.deepEqual(parseCommand(["start", "--port"]), { kind: "unknown", input: "start --port" });
  });
});

describe("CLI のパッケージ", () => {
  it("依存の範囲が、まとめる元のパッケージとそろっている", async () => {
    const cli = (await manifestOf("apps/cli")).dependencies ?? {};
    const dirs = (
      await Promise.all(
        ["apps", "packages"].map(async (parent) =>
          (await readdir(join(ROOT, parent))).map((name) => join(parent, name)),
        ),
      )
    ).flat();
    for (const dir of dirs) {
      for (const [name, range] of Object.entries((await manifestOf(dir)).dependencies ?? {})) {
        if (cli[name] !== undefined) {
          assert.equal(range, cli[name], `${dir} の ${name}`);
        }
      }
    }
  });
});

describe("watchDirectory", () => {
  it("定義が書き換わったら 1 回だけ知らせ、ほかのファイルでは知らせない", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tasuki-watch-"));
    let calls = 0;
    const stop = watchDirectory(dir, async () => {
      calls += 1;
    });
    try {
      await writeFile(join(dir, "memo.txt"), "x");
      await sleep(300);
      assert.equal(calls, 0);
      await writeFile(join(dir, "a.yaml"), "x");
      await writeFile(join(dir, "a.yaml"), "y");
      await sleep(300);
      assert.equal(calls, 1);
    } finally {
      stop();
    }
  });

  it("フォルダが無くなったら、見張りが止まったことを知らせる", async (t) => {
    const warn = t.mock.method(console, "warn", () => undefined);
    const dir = await mkdtemp(join(tmpdir(), "tasuki-watch-"));
    const stop = watchDirectory(dir, async () => undefined);
    try {
      await rm(dir, { recursive: true });
      await sleep(300);
      assert.equal(warn.mock.callCount(), 1);
    } finally {
      stop();
    }
  });
});
