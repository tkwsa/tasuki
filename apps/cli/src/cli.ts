#!/usr/bin/env node
// パッケージとして入れたときの入口。実行したフォルダの workflows/ と .env を使う
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCommand, USAGE } from "./command.ts";

// 画面のファイル（build-cli.ts が書き出す）
const ASSETS_DIR = join(import.meta.dirname, "studio");

function packageVersion(): string {
  const manifest = readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8");
  return (JSON.parse(manifest) as { version: string }).version;
}

/** 設定は読み込んだ時点の環境変数で決まるので、設定を使うものを import する前に呼ぶ */
function loadEnv(): void {
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
}

async function run(watch: boolean): Promise<void> {
  loadEnv();
  const { startStandalone } = await import("@tasuki/standalone/start.ts");
  await startStandalone({ watch, assetsDir: ASSETS_DIR });
}

const command = parseCommand(process.argv.slice(2));
if (command.kind === "run") {
  await run(command.watch);
} else if (command.kind === "build-cloudflare") {
  loadEnv();
  const { buildCloudflare } = await import("./build-cloudflare.ts");
  await buildCloudflare(ASSETS_DIR).catch(function report(error: Error) {
    console.error(error.message);
    process.exitCode = 1;
  });
} else if (command.kind === "version") {
  console.info(packageVersion());
} else if (command.kind === "help") {
  console.info(USAGE);
} else {
  console.error(`分からないコマンド: ${command.input}\n\n${USAGE}`);
  process.exitCode = 1;
}
