import { watch } from "node:fs";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { WORKFLOWS_DIR } from "../env.ts";
import { WorkflowStore } from "./store.ts";
import type { WorkflowFiles } from "./store-files.ts";

const EXTENSION = ".yaml";

function hasCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException).code === code;
}

/**
 * `{dir}/{id}.yaml` に定義を置く。
 * 毎回ディスクから読むので、エディタで直接書き換えても画面には反映される。
 */
export function directoryFiles(dir: string): WorkflowFiles {
  function path(id: string): string {
    return join(dir, `${id}${EXTENSION}`);
  }
  return {
    async ids() {
      return (await readdir(dir))
        .filter(function (file) {
          return file.endsWith(EXTENSION);
        })
        .map(function (file) {
          return file.slice(0, -EXTENSION.length);
        });
    },
    async read(id) {
      try {
        return await readFile(path(id), "utf8");
      } catch (error) {
        if (hasCode(error, "ENOENT")) {
          return null;
        }
        throw error;
      }
    },
    async create(id, source) {
      try {
        await writeFile(path(id), source, { encoding: "utf8", flag: "wx" });
        return true;
      } catch (error) {
        if (hasCode(error, "EEXIST")) {
          return false;
        }
        throw error;
      }
    },
    async update(id, source) {
      try {
        await access(path(id));
      } catch {
        return false;
      }
      await writeFile(path(id), source, "utf8");
      return true;
    },
  };
}

// エディタの保存は 1 回でも通知が続けて来るので、落ち着くまで待つ
const WATCH_DELAY_MS = 100;

/** dir の定義が書き換わったら onChange を呼ぶ。返り値で見張りをやめる */
export function watchDirectory(dir: string, onChange: () => Promise<void>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(dir, function (_event, file) {
    if (file !== null && !file.endsWith(EXTENSION)) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(function () {
      onChange().catch(function report(error: unknown) {
        console.error("[workflows] 読み直せなかった:", error);
      });
    }, WATCH_DELAY_MS);
  });
  return function stop() {
    clearTimeout(timer);
    watcher.close();
  };
}

/** WORKFLOWS_DIR の定義を読む保存先（無ければフォルダを作る） */
export async function openWorkflowStore(): Promise<WorkflowStore> {
  await mkdir(WORKFLOWS_DIR, { recursive: true });
  return new WorkflowStore(directoryFiles(WORKFLOWS_DIR));
}
