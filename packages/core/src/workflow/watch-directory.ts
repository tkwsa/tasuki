import { existsSync, watch } from "node:fs";
import { EXTENSION } from "./store-fs.ts";

// エディタの保存は 1 回でも通知が続けて来るので、落ち着くまで待つ
const DELAY_MS = 100;

/** dir の定義が書き換わったら onChange を呼ぶ。返り値で見張りをやめる */
export function watchDirectory(dir: string, onChange: () => Promise<void>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(dir, function (_event, file) {
    // フォルダごと消えると、同じ名前で作り直されても通知は来ない
    if (!existsSync(dir)) {
      console.warn(`[workflows] ${dir} が無くなり見張りが止まった。作り直したら再起動する`);
      stop();
      return;
    }
    if (file !== null && !file.endsWith(EXTENSION)) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(function () {
      onChange().catch(function report(error: unknown) {
        console.error("[workflows] 読み直せなかった:", error);
      });
    }, DELAY_MS);
  });
  watcher.on("error", function report(error) {
    console.error("[workflows] 見張りが止まった。再起動する:", error);
  });
  function stop(): void {
    clearTimeout(timer);
    watcher.close();
  }
  return stop;
}
