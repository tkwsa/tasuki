import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..");

/** `tasuki init` が置くファイルの元。リポにすでにあるものは写し、二重に持たない */
const TEMPLATES: Record<string, string> = {
  "hello.yaml": "workflows/hello.yaml",
  // npm は .env で始まるファイルを同梱しないことがあるので、点の無い名前にする
  "env.example": ".env.example",
  "slack-app-manifest.yaml": "apps/cli/templates/slack-app-manifest.yaml",
  "slack-app-manifest.cloudflare.yaml": "apps/cli/templates/slack-app-manifest.cloudflare.yaml",
  "wrangler.jsonc": "apps/cloudflare/wrangler.example.jsonc",
  "wrangler.studio.jsonc": "apps/cloudflare/wrangler.studio.example.jsonc",
};

export async function copyTemplates(out: string): Promise<void> {
  await mkdir(out, { recursive: true });
  await Promise.all(
    Object.entries(TEMPLATES).map(function ([name, source]) {
      return copyFile(join(ROOT, source), join(out, name));
    }),
  );
}
