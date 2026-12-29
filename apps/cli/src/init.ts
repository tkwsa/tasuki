import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { conflictingScripts, mergeAllowBuilds, mergeIgnores, mergeScripts } from "./init-merge.ts";

const LOCAL = {
  files: { ".env.example": "env.example", "slack-app-manifest.yaml": "slack-app-manifest.yaml" },
  scripts: { dev: "tasuki dev", start: "tasuki start" },
  ignores: ["node_modules/", ".tasuki/", ".env"],
};

const WITH_CLOUDFLARE = {
  files: {
    ...LOCAL.files,
    "wrangler.jsonc": "wrangler.jsonc",
    "wrangler.studio.jsonc": "wrangler.studio.jsonc",
    "slack-app-manifest.cloudflare.yaml": "slack-app-manifest.cloudflare.yaml",
  },
  scripts: {
    ...LOCAL.scripts,
    "dev:cf": "wrangler dev",
    deploy: "wrangler deploy",
    "deploy:studio": "wrangler deploy -c wrangler.studio.jsonc",
  },
  ignores: [...LOCAL.ignores, ".wrangler/", ".dev.vars"],
};

/** wrangler の依存のビルドスクリプト。扱いを決めておかないと pnpm が止まる */
const WRANGLER_BUILDS = ["esbuild", "workerd", "sharp"];

async function hasWorkflows(dir: string): Promise<boolean> {
  return (
    existsSync(dir) &&
    (await readdir(dir)).some(function (name) {
      return name.endsWith(".yaml");
    })
  );
}

type Options = { dir: string; templatesDir: string; cloudflare: boolean };

/**
 * 使う側のリポジトリに要るファイルを置き、したことを 1 行ずつ返す。すでにあるファイルは上書きしない。
 * 途中で失敗したときに半端に書き換えないよう、中身を全部決めてから書く
 */
export async function initProject({ dir, templatesDir, cloudflare }: Options): Promise<string[]> {
  const log: string[] = [];
  const planned = new Map<string, string>();

  async function place(path: string, template: string): Promise<void> {
    if (existsSync(join(dir, path))) {
      log.push(`そのまま  ${path}（すでにある）`);
      return;
    }
    // 元のファイルの 1 行目の「使う側のリポジトリに置く」という説明は、置いた後には要らない
    const source = await readFile(join(templatesDir, template), "utf8");
    planned.set(path, template.endsWith(".jsonc") ? source.replace(/^\/\/.*\n/, "") : source);
    log.push(`作った    ${path}`);
  }

  async function merge(path: string, add: (source: string) => string | null): Promise<void> {
    const exists = existsSync(join(dir, path));
    const merged = add(exists ? await readFile(join(dir, path), "utf8") : "");
    if (merged === null) {
      log.push(`そのまま  ${path}（足すものが無い）`);
      return;
    }
    planned.set(path, merged);
    log.push(`${exists ? "足した   " : "作った   "} ${path}`);
  }

  if (!existsSync(join(dir, "package.json"))) {
    throw new Error("package.json が無い（リポジトリの一番上で、pnpm init をしてから動かす）");
  }
  const { files, scripts, ignores } = cloudflare ? WITH_CLOUDFLARE : LOCAL;
  await merge("package.json", function (source) {
    log.push(...conflictingScripts(source, scripts));
    return mergeScripts(source, scripts);
  });
  await merge(".gitignore", function (source) {
    return mergeIgnores(source, ignores);
  });
  if (cloudflare) {
    await merge("pnpm-workspace.yaml", function (source) {
      return mergeAllowBuilds(source, WRANGLER_BUILDS);
    });
  }
  for (const [path, template] of Object.entries(files)) {
    await place(path, template);
  }
  // 自分の定義があるなら、サンプルは足さない
  if (!(await hasWorkflows(join(dir, "workflows")))) {
    await place("workflows/hello.yaml", "hello.yaml");
  }
  for (const [path, content] of planned) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return log;
}
