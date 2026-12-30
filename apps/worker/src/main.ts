// Worker だけを動かす入口。POST /jobs で Job を受けて動かす（Cloud Tasks や Cloud Scheduler から呼ぶ）
import { serve } from "@hono/node-server";
import {
  booleanEnv,
  onShutdown,
  portEnv,
  SHUTDOWN_GRACE_MS,
  WORKFLOWS_DIR,
} from "@tasuki/core/env.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { workerTokenFromEnv } from "@tasuki/core/jobs/job.ts";
import { watchInterrupted } from "@tasuki/core/jobs/run-claimed.ts";
import { configureLogsFromEnv } from "@tasuki/core/log-env.ts";
import { needsDurable } from "@tasuki/core/workflow/engine.ts";
import { trackInFlight } from "@tasuki/core/workflow/runner.ts";
import { openWorkflowStore } from "@tasuki/core/workflow/store-fs.ts";
import { createWorkerApp } from "./app.ts";
import { openRunState } from "./run-state.ts";
import { createWorkerRuntime } from "./runtime.ts";
import { slackPoster } from "./slack-poster.ts";

const PORT = portEnv("PORT", 3200);
const HOST = process.env.HOST ?? "127.0.0.1";
const token = workerTokenFromEnv(process.env);

configureLogsFromEnv(process.env, "text");
const store = await openWorkflowStore();
// ボタンを受ける Gateway が別のプロセスなので、返事を受け取れない。動かしてから止まらないよう、先に断る
const waiting = (await store.workflows()).filter(needsDurable);
if (waiting.length > 0) {
  const ids = waiting.map(function name({ id }) {
    return id;
  });
  throw new Error(`Worker を分ける構成では approval を使えない（${ids.join(", ")}）`);
}
const botToken = process.env.SLACK_BOT_TOKEN ?? "";
const poster = botToken === "" ? null : slackPoster(botToken, fetch);
const { history, jobs, sql } = openRunState(process.env);
function slack() {
  return poster;
}
const runtime = createWorkerRuntime(store, history, slack, sql);
const runOtherVersion = booleanEnv("RUN_OTHER_VERSION");
const deps = { store, run: runtime.run, history, fetch, jobs, runOtherVersion };
// 取るところから状態を残し終えるまでを待てるよう、実行だけでなく Job ごと数える
const inFlight = trackInFlight(createJobHandler(deps));
const app = createWorkerApp(inFlight.run, token);
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, function (info) {
  console.info(`[worker] http://${HOST}:${info.port}/jobs で受ける（定義: ${WORKFLOWS_DIR}）`);
});

watchInterrupted(jobs);

onShutdown(async function stop() {
  server.close();
  await inFlight.drain(SHUTDOWN_GRACE_MS);
});
