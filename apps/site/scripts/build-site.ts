// LP（apps/site/pages/）とブラウザで動くデモ（apps/site/src/demo/browser.tsx）を site-dist/ に書き出す。
// --serve を付けると、書き出したものを手元で配る
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readAllFiles } from "@tasuki/core/workflow/store-files.ts";
import { directoryFiles } from "@tasuki/core/workflow/store-fs.ts";
import { ICONS_DIR, studioBuildOptions } from "@tasuki/studio/scripts/studio-build.ts";
import { THEME_CSS } from "@tasuki/studio/server/theme.ts";
import { build, context } from "esbuild";

const OUT = "site-dist";
const PAGES = join("apps", "site", "pages");
const PARTIALS = join(PAGES, "partials");
// lint の行数に収まるよう分けたスタイル。style.css が @import で読み、1 ファイルにまとめて配る
const STYLES = join(PAGES, "css");
// LP の長い節は pages/partials/ に分けて置き、index.html のこの行に差し込む（pages/ をそのまま開いても節は出ない）
const INCLUDE = /^[ \t]*<!-- include: ([\w-]+\.html) -->$/gm;

async function expandIncludes(page: string): Promise<string> {
  const parts = new Map(
    await Promise.all(
      [...page.matchAll(INCLUDE)].map(async function (match) {
        // 一致したなら名前の組は必ずある
        const name = match[1] ?? "";
        return [name, (await readFile(join(PARTIALS, name), "utf8")).trimEnd()] as const;
      }),
    ),
  );
  const expanded = page.replace(INCLUDE, function (_line, name: string) {
    return parts.get(name) ?? "";
  });
  // 目印の書き間違いで節が黙って消えないよう、展開しきれなかった目印があれば止める
  if (/<!--\s*include:/.test(expanded)) {
    throw new Error(
      "index.html に展開できない include の目印がある（<!-- include: name.html --> の 1 行で書く）",
    );
  }
  return expanded;
}

// デモには英語の画面に合わせた英語のワークフローを埋め込む
const workflows = await readAllFiles(directoryFiles("apps/site/src/demo/workflows"));

await rm(OUT, { recursive: true, force: true });
await cp(PAGES, OUT, {
  recursive: true,
  filter(source) {
    return source !== PARTIALS && source !== STYLES;
  },
});
// 画面と同じアイコンを、サイトの直下に置く
await cp(ICONS_DIR, OUT, { recursive: true });
await writeFile(
  join(OUT, "index.html"),
  await expandIncludes(await readFile(join(PAGES, "index.html"), "utf8")),
);
await build({
  entryPoints: [join(PAGES, "style.css")],
  outfile: join(OUT, "style.css"),
  bundle: true,
});
// LP とデモの読み込み中の画面が使う wanoiro のテーマ（画面と同じトークン）
await writeFile(join(OUT, "theme.css"), `${THEME_CSS}\n`);
// LP とデモが共通で読む Cookie 同意バナーと GA4（tasuki.tkwsa.dev で開いたときだけ動く）
await build({
  entryPoints: [join("apps", "site", "src", "consent", "main.ts")],
  outfile: join(OUT, "consent.js"),
  bundle: true,
  format: "esm",
  minify: true,
});

const serve = process.argv.includes("--serve");
const options = studioBuildOptions(
  "apps/site/src/demo/browser.tsx",
  join(OUT, "demo", "app.js"),
  serve,
  {
    DEMO_WORKFLOWS: JSON.stringify(workflows),
  },
);

if (serve) {
  const ctx = await context(options);
  const { port } = await ctx.serve({ servedir: OUT, host: "127.0.0.1" });
  console.info(`[site] http://127.0.0.1:${port}/`);
} else {
  await build(options);
  console.info(`[site] ${OUT}/ に書き出した`);
}
