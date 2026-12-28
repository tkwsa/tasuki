// リポの中で 1 プロセスで動かす入口（pnpm dev / start）
import { startStandalone } from "./start.ts";

await startStandalone();
