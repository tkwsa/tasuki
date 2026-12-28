import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { directoryFiles } from "@tasuki/core/workflow/store-fs.ts";

const OUT = ".tasuki/cloudflare/worker.js";

/** 定義を同梱した Worker の入口を作る。読めない定義があれば作らずに止める（デプロイしてから気づかないように） */
export async function buildCloudflare(): Promise<void> {
  const entries = await new WorkflowStore(directoryFiles(WORKFLOWS_DIR)).list();
  const errors = entries.flatMap(function (entry) {
    if (!entry.ok) {
      return entry.errors.map(function (error) {
        return `${entry.id}.yaml: ${error}`;
      });
    }
    const { trigger } = entry.workflow;
    // 毎分しか起きないので、秒まで書いた cron は書いたとおりに動かない
    return trigger.type === "schedule" && trigger.cron.trim().split(/\s+/).length > 5
      ? [`${entry.id}.yaml: Cloudflare では cron に秒を書けない（${trigger.cron}）`]
      : [];
  });
  if (errors.length > 0) {
    throw new Error(`定義を直してからデプロイする:\n${errors.join("\n")}`);
  }
  const sources = Object.fromEntries(
    entries.map(function ({ id, source }) {
      return [id, source];
    }),
  );
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(
    OUT,
    `// tasuki build-cloudflare が作ったファイル。直接書き換えない
import { createTasuki } from "tasuki/cloudflare";

const { JobWorkflow, handler } = createTasuki(${JSON.stringify(sources, null, 2)});

export { JobWorkflow };
export default handler;
`,
  );
  console.info(`[cloudflare] ${entries.length} 件の定義を ${OUT} に書き出した`);
}
