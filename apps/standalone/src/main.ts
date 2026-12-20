// Gateway・Studio・Worker を 1 プロセスで動かす入口（pnpm dev / start）。キューは既定で同じプロセスの中
import { serve } from "@hono/node-server";
import { booleanEnv, onShutdown, SHUTDOWN_GRACE_MS, WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { runHistoryFromEnv } from "@tasuki/core/workflow/history-sqlite.ts";
import { openWorkflowStore } from "@tasuki/core/workflow/store-fs.ts";
import { createGateway, type Gateway } from "@tasuki/gateway/gateway.ts";
import { queueFromEnv } from "@tasuki/gateway/queue/queue.ts";
import { createUiApp } from "@tasuki/studio/server/app.ts";
import { allowedHosts, HOST, PORT } from "@tasuki/studio/server/env.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";

const store = await openWorkflowStore();
const history = runHistoryFromEnv(process.env);

// 受け口が積んだ Job も、画面のテスト実行も、同じ runtime で動かす（停止のときにまとめて待てる）。
// Slack に投稿する口は gateway が持ち、つながったかどうかは後で決まるので、投稿のたびに引く
let gateway: Gateway | null = null;
const { run, drain } = createWorkerRuntime(store, history, function slack() {
  return gateway?.poster() ?? null;
});
gateway = createGateway(store, queueFromEnv(process.env, createJobHandler({ store, run, fetch })), {
  PORT,
});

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
await gateway.start();

onShutdown(async function stop() {
  server.close();
  await gateway?.stop();
  // 動いているワークフローを、基盤が強制終了するまでの猶予の中で待つ
  await drain(SHUTDOWN_GRACE_MS);
});
