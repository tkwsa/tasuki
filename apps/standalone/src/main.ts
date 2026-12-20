// Gateway・Studio・Worker を 1 プロセスで動かす入口（pnpm dev / start）。キューは既定で同じプロセスの中
import { mkdir } from "node:fs/promises";
import { serve } from "@hono/node-server";
import { booleanEnv, SHUTDOWN_GRACE_MS, WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { queueConfigFromEnv } from "@tasuki/core/jobs/queue-config.ts";
import { createQueue } from "@tasuki/core/jobs/queue-from-env.ts";
import { RunHistory } from "@tasuki/core/workflow/history.ts";
import { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { directoryFiles } from "@tasuki/core/workflow/store-fs.ts";
import { createGateway } from "@tasuki/gateway/gateway.ts";
import { createUiApp } from "@tasuki/studio/server/app.ts";
import { allowedHosts, HOST, PORT } from "@tasuki/studio/server/env.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";

await mkdir(WORKFLOWS_DIR, { recursive: true });
const store = new WorkflowStore(directoryFiles(WORKFLOWS_DIR));
const history = new RunHistory();

// 受け口が積んだ Job も、画面のテスト実行も、同じ runtime で動かす（停止のときにまとめて待てる）。
// Slack に投稿する口は gateway が作るので、作ったあとで渡す
const { deps, run, drain } = createWorkerRuntime(store, history, null);
const queue = createQueue(queueConfigFromEnv(process.env), createJobHandler({ store, run, fetch }));
const gateway = createGateway(store, queue, [PORT]);
deps.slack = gateway.poster;

// 画面は Slack の接続を待たずに起動する（Slack に出られなくても画面とテスト実行は使える）
const ui = createUiApp({
  store,
  history,
  run,
  jobs: gateway.jobs,
  slackConnected: gateway.slackConnected,
  allowedHosts: allowedHosts(HOST, PORT),
  readOnly: booleanEnv("UI_READ_ONLY"),
});
const server = serve({ fetch: ui.fetch, port: PORT, hostname: HOST }, function (info) {
  console.info(`[ui] http://${HOST}:${info.port} （定義: ${WORKFLOWS_DIR}）`);
});

await gateway.start(function slackDown() {
  // Socket Mode で Slack につながらなくても、画面とテスト実行は使えるようにする
  deps.slack = null;
});

async function shutdown(): Promise<void> {
  server.close();
  await gateway.stop();
  // 動いているワークフローを、基盤が強制終了するまでの猶予の中で待つ
  await drain(SHUTDOWN_GRACE_MS);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
