import { serve } from "@hono/node-server";
import { booleanEnv, onShutdown, SHUTDOWN_GRACE_MS, WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import { claimOrRun } from "@tasuki/core/jobs/claim-or-run.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { watchInterrupted } from "@tasuki/core/jobs/run-claimed.ts";
import { configureLogsFromEnv } from "@tasuki/core/log-env.ts";
import { memoryApprovals } from "@tasuki/core/workflow/memory-approvals.ts";
import { trackInFlight } from "@tasuki/core/workflow/runner.ts";
import { openWorkflowStore } from "@tasuki/core/workflow/store-fs.ts";
import { watchDirectory } from "@tasuki/core/workflow/watch-directory.ts";
import { createGateway, type Gateway } from "@tasuki/gateway/gateway.ts";
import { queueFromEnv } from "@tasuki/gateway/queue/queue.ts";
import { createUiApp } from "@tasuki/studio/server/app.ts";
import { allowedHosts, HOST, PORT } from "@tasuki/studio/server/env.ts";
import { openRunState } from "@tasuki/worker/run-state.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";
import { warnApprovals } from "./warn-approvals.ts";

export type StandaloneOptions = {
  /** 画面のファイルの置き場所。省略時は studio-dist */
  assetsDir?: string;
  /** 定義のフォルダを見張り、エディタで書き換えられたら定期実行を登録し直す */
  watch?: boolean;
};

/** Gateway・Studio・Worker を 1 プロセスで動かす。キューは既定で同じプロセスの中 */
export async function startStandalone(options: StandaloneOptions = {}): Promise<void> {
  configureLogsFromEnv(process.env, "text");
  const store = await openWorkflowStore();
  const { history, jobs: records, shared, sql } = openRunState(process.env);

  // 受け口が積んだ Job も、画面のテスト実行も、同じ runtime で動かす（停止のときにまとめて待てる）。
  // Slack に投稿する口は gateway が持ち、つながったかどうかは後で決まるので、投稿のたびに引く
  let gateway: Gateway | null = null;
  function slack() {
    return gateway?.poster() ?? null;
  }
  // 何台かで動かすと、押されたボタンが待っていない台に届くことがあるので、使えないことにする
  const approvals = shared ? undefined : memoryApprovals();
  await warnApprovals(store, shared);
  const { run, drain } = createWorkerRuntime(store, history, slack, sql, approvals);
  // 共有の置き場所に届かないときは、ほかの台が動かしているか分からないので動かさない
  const jobs = shared ? records : claimOrRun(records);
  const runOtherVersion = booleanEnv("RUN_OTHER_VERSION");
  const inFlight = trackInFlight(
    createJobHandler({ store, run, history, fetch, jobs, runOtherVersion }),
  );
  const queue = queueFromEnv(process.env, inFlight.run);
  gateway = createGateway(store, queue, { PORT }, approvals);

  // 画面は Slack の接続を待たずに起動する（Slack に出られなくても画面とテスト実行は使える）
  const ui = createUiApp({
    store,
    history,
    run,
    jobs: gateway.jobs,
    slackConnected: gateway.slackConnected,
    allowedHosts: allowedHosts(HOST, PORT),
    assetsDir: options.assetsDir,
    readOnly: booleanEnv("UI_READ_ONLY"),
  });
  const server = serve({ fetch: ui.fetch, port: PORT, hostname: HOST }, function (info) {
    console.info(`[ui] http://${HOST}:${info.port} （定義: ${WORKFLOWS_DIR}）`);
  });
  // Slack につながるまで待たされることがあるので、見張りは先に始める
  const unwatch = options.watch
    ? watchDirectory(WORKFLOWS_DIR, function reload() {
        return store.notify();
      })
    : null;
  watchInterrupted(jobs);
  await gateway.start();

  onShutdown(async function stop() {
    unwatch?.();
    server.close();
    await gateway?.stop();
    // 動いているワークフローを、基盤が強制終了するまでの猶予の中で待つ
    await Promise.all([inFlight.drain(SHUTDOWN_GRACE_MS), drain(SHUTDOWN_GRACE_MS)]);
  });
}
