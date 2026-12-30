// CLI のパッケージの中身を apps/cli/dist/ に書き出す（@tasuki/* は 1 本にまとめ、外のライブラリは依存のまま残す）
import { chmod, copyFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { serverStudioOptions } from "@tasuki/studio/scripts/studio-build.ts";
import { build } from "esbuild";
import { copyTemplates } from "./copy-templates.ts";

const CLI = join(import.meta.dirname, "..");
const OUT = join(CLI, "dist");

const manifest = JSON.parse(await readFile(join(CLI, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
};

await rm(OUT, { recursive: true, force: true });
const [server] = await Promise.all([
  build({
    entryPoints: {
      cli: join(CLI, "src", "cli.ts"),
      cloudflare: join(CLI, "..", "cloudflare", "src", "index.ts"),
      "cloudflare-studio": join(CLI, "..", "cloudflare", "src", "studio.ts"),
    },
    outdir: OUT,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    external: [...Object.keys(manifest.dependencies), "cloudflare:workers"],
    metafile: true,
    logLevel: "warning",
  }),
  build(serverStudioOptions(join(OUT, "studio"), false)),
  copyTemplates(join(OUT, "templates")),
]);

// 依存に書き忘れたライブラリは黙って取り込まれるので、ここで止める
const bundled = Object.keys(server.metafile.inputs).filter(function (path) {
  return path.includes("node_modules/");
});
if (bundled.length > 0) {
  throw new Error(`apps/cli/package.json の dependencies に無い:\n${bundled.join("\n")}`);
}
// Cloudflare の Worker には、GCP の置き場所を持ち込まない
for (const [output, { inputs }] of Object.entries(server.metafile.outputs)) {
  const gcp = Object.keys(inputs).filter(function (path) {
    return path.includes("packages/gcp/");
  });
  if (output.includes("cloudflare") && gcp.length > 0) {
    throw new Error(`${output} に GCP 用のコードが入った:\n${gcp.join("\n")}`);
  }
}
await chmod(join(OUT, "cli.js"), 0o755);
await copyFile(join(CLI, "..", "..", "LICENSE"), join(OUT, "LICENSE"));
console.info("[cli] apps/cli/dist/ に書き出した");
