// Worker だけを動かす入口。POST /jobs で Job を受けて動かす（Cloud Tasks や Cloud Scheduler から呼ぶ）
import { mkdir } from "node:fs/promises";
import { serve } from "@hono/node-server";
import { SHUTDOWN_GRACE_MS, WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { workerTokenFromEnv } from "@tasuki/core/jobs/queue-config.ts";
import { RunHistory } from "@tasuki/core/workflow/history.ts";
import { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { directoryFiles } from "@tasuki/core/workflow/store-fs.ts";
import { createWorkerApp } from "./app.ts";
import { createWorkerRuntime } from "./runtime.ts";
import { slackPoster } from "./slack-poster.ts";

const PORT = Number(process.env.PORT ?? "3200");
const HOST = process.env.HOST ?? "127.0.0.1";
const token = workerTokenFromEnv(process.env);

await mkdir(WORKFLOWS_DIR, { recursive: true });
const store = new WorkflowStore(directoryFiles(WORKFLOWS_DIR));
const botToken = process.env.SLACK_BOT_TOKEN ?? "";
const runtime = createWorkerRuntime(
  store,
  new RunHistory(),
  botToken === "" ? null : slackPoster(botToken, fetch),
);
const app = createWorkerApp(createJobHandler({ store, run: runtime.run, fetch }), token);
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, function (info) {
  console.info(`[worker] http://${HOST}:${info.port}/jobs で受ける（定義: ${WORKFLOWS_DIR}）`);
});

async function shutdown(): Promise<void> {
  server.close();
  await runtime.drain(SHUTDOWN_GRACE_MS);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
