// Worker だけを動かす入口。POST /jobs で Job を受けて動かす（Cloud Tasks や Cloud Scheduler から呼ぶ）
import { serve } from "@hono/node-server";
import {
  booleanEnv,
  onShutdown,
  portEnv,
  SHUTDOWN_GRACE_MS,
  WORKFLOWS_DIR,
} from "@tasuki/core/env.ts";
import { jobClaimsFromEnv } from "@tasuki/core/jobs/claims-sqlite.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { workerTokenFromEnv } from "@tasuki/core/jobs/job.ts";
import { configureLogsFromEnv } from "@tasuki/core/log-env.ts";
import { runHistoryFromEnv } from "@tasuki/core/workflow/history-sqlite.ts";
import { openWorkflowStore } from "@tasuki/core/workflow/store-fs.ts";
import { createWorkerApp } from "./app.ts";
import { createWorkerRuntime } from "./runtime.ts";
import { slackPoster } from "./slack-poster.ts";

const PORT = portEnv("PORT", 3200);
const HOST = process.env.HOST ?? "127.0.0.1";
const token = workerTokenFromEnv(process.env);

configureLogsFromEnv(process.env, "text");
const store = await openWorkflowStore();
const botToken = process.env.SLACK_BOT_TOKEN ?? "";
const poster = botToken === "" ? null : slackPoster(botToken, fetch);
const history = runHistoryFromEnv(process.env);
const runtime = createWorkerRuntime(store, history, function slack() {
  return poster;
});
const claim = jobClaimsFromEnv(process.env);
const runOtherVersion = booleanEnv("RUN_OTHER_VERSION");
const deps = { store, run: runtime.run, history, fetch, claim, runOtherVersion };
const handle = createJobHandler(deps);
const app = createWorkerApp(handle, token);
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, function (info) {
  console.info(`[worker] http://${HOST}:${info.port}/jobs で受ける（定義: ${WORKFLOWS_DIR}）`);
});

onShutdown(async function stop() {
  server.close();
  await runtime.drain(SHUTDOWN_GRACE_MS);
});
