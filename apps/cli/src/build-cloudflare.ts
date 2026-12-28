import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { directoryFiles } from "@tasuki/core/workflow/store-fs.ts";

const OUT = ".tasuki/cloudflare/worker.js";

// 定期実行の id（cron-<分>-<ワークフローの id>）を、Workflows の上限の 100 文字に収める
const MAX_ID_LENGTH = 80;

/** 定義としては正しくても、Cloudflare では書いたとおりに動かないもの */
function cloudflareProblems({ id, trigger }: Workflow): string[] {
  if (trigger.type !== "schedule") {
    return [];
  }
  return [
    // 毎分しか起きないので、秒は効かない
    ...(trigger.cron.trim().split(/\s+/).length > 5
      ? [`cron に秒を書けない（${trigger.cron}）`]
      : []),
    // 手元ではマシンの時刻で動くが、Cloudflare では UTC になり、黙ってずれる
    ...(trigger.timezone === undefined ? ["timezone を書く（省略すると UTC で動く）"] : []),
    ...(id.length > MAX_ID_LENGTH ? [`id を ${MAX_ID_LENGTH} 文字までにする`] : []),
  ];
}

/** 定義を同梱した Worker の入口を作る。直すところがあれば作らずに止める（デプロイしてから気づかないように） */
export async function buildCloudflare(): Promise<void> {
  const entries = await new WorkflowStore(directoryFiles(WORKFLOWS_DIR)).list();
  if (entries.length === 0) {
    throw new Error(`${WORKFLOWS_DIR} に定義（*.yaml）が無い`);
  }
  const errors = entries.flatMap(function (entry) {
    return (entry.ok ? cloudflareProblems(entry.workflow) : entry.errors).map(function (error) {
      return `${entry.id}.yaml: ${error}`;
    });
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
