import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { mergeAllowBuilds, mergeIgnores, mergeScripts } from "./init-merge.ts";

const LOCAL = {
  files: { ".env.example": "env.example", "slack-app-manifest.yaml": "slack-app-manifest.yaml" },
  scripts: { dev: "tasuki dev", start: "tasuki start" },
  ignores: ["node_modules/", ".tasuki/", ".env"],
};

const CLOUDFLARE = {
  files: {
    "wrangler.jsonc": "wrangler.jsonc",
    "wrangler.studio.jsonc": "wrangler.studio.jsonc",
    "slack-app-manifest.cloudflare.yaml": "slack-app-manifest.cloudflare.yaml",
  },
  scripts: {
    "dev:cf": "wrangler dev",
    deploy: "wrangler deploy",
    "deploy:studio": "wrangler deploy -c wrangler.studio.jsonc",
  },
  ignores: [".wrangler/", ".dev.vars"],
};

/** wrangler の依存のビルドスクリプト。扱いを決めておかないと pnpm が止まる */
const WRANGLER_BUILDS = ["esbuild", "workerd", "sharp"];

type Options = { dir: string; templatesDir: string; cloudflare: boolean };

/** 使う側のリポジトリに要るファイルを置き、したことを 1 行ずつ返す。すでにあるファイルは上書きしない */
export async function initProject({ dir, templatesDir, cloudflare }: Options): Promise<string[]> {
  const log: string[] = [];

  async function place(path: string, template: string): Promise<void> {
    const target = join(dir, path);
    if (existsSync(target)) {
      log.push(`そのまま  ${path}（すでにある）`);
      return;
    }
    // 元のファイルの 1 行目の「使う側のリポジトリに置く」という説明は、置いた後には要らない
    const source = await readFile(join(templatesDir, template), "utf8");
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, template.endsWith(".jsonc") ? source.replace(/^\/\/.*\n/, "") : source);
    log.push(`作った    ${path}`);
  }

  async function merge(path: string, add: (source: string) => string | null): Promise<void> {
    const target = join(dir, path);
    const exists = existsSync(target);
    const merged = add(exists ? await readFile(target, "utf8") : "");
    if (merged === null) {
      log.push(`そのまま  ${path}（足すものが無い）`);
      return;
    }
    await writeFile(target, merged);
    log.push(`${exists ? "足した   " : "作った   "} ${path}`);
  }

  if (!existsSync(join(dir, "package.json"))) {
    throw new Error("package.json が無い（リポジトリの一番上で、pnpm init をしてから動かす）");
  }
  const parts = cloudflare ? [LOCAL, CLOUDFLARE] : [LOCAL];
  for (const { files, scripts, ignores } of parts) {
    await merge("package.json", function (source) {
      return mergeScripts(source, scripts);
    });
    await merge(".gitignore", function (source) {
      return mergeIgnores(source, ignores);
    });
    for (const [path, template] of Object.entries(files)) {
      await place(path, template);
    }
  }
  // 自分の定義があるなら、サンプルは足さない
  const workflows = join(dir, "workflows");
  if (!existsSync(workflows) || (await readdir(workflows)).length === 0) {
    await place("workflows/hello.yaml", "hello.yaml");
  }
  if (cloudflare) {
    await merge("pnpm-workspace.yaml", function (source) {
      return mergeAllowBuilds(source, WRANGLER_BUILDS);
    });
  }
  return log;
}
