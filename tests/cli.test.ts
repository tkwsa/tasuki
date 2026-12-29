import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { copyTemplates } from "../apps/cli/scripts/copy-templates.ts";
import { parseCommand } from "../apps/cli/src/command.ts";
import { initProject } from "../apps/cli/src/init.ts";
import { mergeAllowBuilds, mergeIgnores } from "../apps/cli/src/init-merge.ts";
import { parseWorkflow } from "../packages/core/src/workflow/schema.ts";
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

describe("tasuki init", () => {
  const setup = async () => {
    const root = await mkdtemp(join(tmpdir(), "tasuki-init-"));
    const dir = join(root, "repo");
    const templatesDir = join(root, "templates");
    await mkdir(dir);
    await copyTemplates(templatesDir);
    const read = (path: string) => readFile(join(dir, path), "utf8");
    const init = (cloudflare: boolean) => initProject({ dir, templatesDir, cloudflare });
    return { dir, read, init };
  };

  it("--cloudflare だけを受け取る", () => {
    assert.deepEqual(parseCommand(["init"]), { kind: "init", cloudflare: false });
    assert.deepEqual(parseCommand(["init", "--cloudflare"]), { kind: "init", cloudflare: true });
    assert.equal(parseCommand(["init", "--cf"]).kind, "unknown");
  });

  it("手元で動かすファイルを置き、2 回目は何も変えない", async () => {
    const { dir, read, init } = await setup();
    await writeFile(join(dir, "package.json"), '{\n  "name": "x"\n}\n');
    await init(false);
    assert.deepEqual(JSON.parse(await read("package.json")), {
      name: "x",
      scripts: { dev: "tasuki dev", start: "tasuki start" },
    });
    assert.equal(await read(".gitignore"), "node_modules/\n.tasuki/\n.env\n");
    assert.equal(parseWorkflow(await read("workflows/hello.yaml")).ok, true);
    const files = (await readdir(dir)).sort();
    assert.equal(files.includes("wrangler.jsonc"), false);
    const log = await init(false);
    assert.equal(
      log.every((line) => line.startsWith("そのまま")),
      true,
      log.join("\n"),
    );
    assert.deepEqual((await readdir(dir)).sort(), files);
  });

  it("あるファイルの中身は変えず、足りないものだけを足す", async () => {
    const { dir, read, init } = await setup();
    await writeFile(join(dir, "package.json"), '{ "scripts": { "dev": "mine" } }');
    await writeFile(join(dir, "wrangler.jsonc"), "mine");
    await mkdir(join(dir, "workflows"));
    await writeFile(join(dir, "workflows", "own.yaml"), "x");
    const log = await init(true);
    assert.match(log.join("\n"), /scripts\.dev は別の内容がある/);
    const { scripts } = JSON.parse(await read("package.json"));
    assert.equal(scripts.dev, "mine");
    assert.equal(scripts["deploy:studio"], "wrangler deploy -c wrangler.studio.jsonc");
    assert.equal(await read("wrangler.jsonc"), "mine");
    assert.match(await read("wrangler.studio.jsonc"), /^\{/);
    assert.deepEqual(await readdir(join(dir, "workflows")), ["own.yaml"]);
  });

  it("読めないファイルがあれば、何も書き換えずに断る", async () => {
    const { dir, read, init } = await setup();
    await writeFile(join(dir, "package.json"), "{}");
    await writeFile(join(dir, "pnpm-workspace.yaml"), "a: [");
    await assert.rejects(init(true), /pnpm-workspace.yaml を YAML として読めない/);
    assert.deepEqual((await readdir(dir)).sort(), ["package.json", "pnpm-workspace.yaml"]);
    assert.equal(await read("package.json"), "{}");
  });

  it("package.json が無ければ、何も置かずに断る", async () => {
    const { dir, init } = await setup();
    await assert.rejects(init(false), /package.json が無い/);
    assert.deepEqual(await readdir(dir), []);
  });

  it(".gitignore と pnpm-workspace.yaml は、書いてあるものを残して足す", () => {
    assert.equal(
      mergeIgnores("/node_modules\ndist", ["node_modules/", ".env"]),
      "/node_modules\ndist\n.env\n",
    );
    assert.equal(
      mergeAllowBuilds("# memo\nallowBuilds:\n  esbuild: true\n", ["esbuild", "sharp"]),
      "# memo\nallowBuilds:\n  esbuild: true\n  sharp: false\n",
    );
    assert.equal(mergeAllowBuilds("allowBuilds:\n", ["sharp"]), "allowBuilds:\n  sharp: false\n");
    assert.equal(mergeAllowBuilds("", ["sharp"]), "allowBuilds:\n  sharp: false\n");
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
