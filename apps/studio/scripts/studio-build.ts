import { cp } from "node:fs/promises";
import { join } from "node:path";
import type { BuildOptions } from "esbuild";

/** アイコンの置き場所。中身は全部配る（mark.svg は、画面には埋め込み、LP では配ったファイルを使う） */
export const ICONS_DIR = join(import.meta.dirname, "..", "assets");

/** Studio（React の画面）を 1 本の JS と CSS にまとめる共通の設定。entry・出力先・埋め込む値は呼ぶ側で決める */
export function studioBuildOptions(
  entry: string,
  outfile: string,
  dev: boolean,
  define: Record<string, string> = {},
): BuildOptions {
  return {
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2023",
    jsx: "automatic",
    minify: !dev,
    loader: { ".svg": "dataurl" },
    // 手元で配るときだけ付ける（公開するファイルを小さく保つ）
    sourcemap: dev,
    define: {
      "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production"),
      ...define,
    },
    logLevel: "warning",
  };
}

/** サーバーが配る Studio（server/shell.ts が読む studio.js と studio.css、アイコン）を outDir に書き出す設定 */
export function serverStudioOptions(outDir: string, dev: boolean): BuildOptions {
  const entry = join(import.meta.dirname, "..", "src", "web", "main.tsx");
  return {
    ...studioBuildOptions(entry, join(outDir, "studio.js"), dev),
    plugins: [
      {
        name: "icons",
        setup(build) {
          build.onEnd(async function copyIcons() {
            await cp(ICONS_DIR, outDir, { recursive: true });
          });
        },
      },
    ],
  };
}
