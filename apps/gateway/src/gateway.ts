import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { booleanEnv, positiveIntEnv, workflowEnv } from "@tasuki/core/env.ts";
import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { SlackPoster } from "@tasuki/core/workflow/engine.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { type ScheduledJob, Scheduler, scheduleFromStore } from "./scheduler.ts";
import { createBoltApp } from "./slack/bolt.ts";
import { slackConfigFromEnv } from "./slack/config.ts";
import { registerHandlers } from "./slack/handlers.ts";
import { createWebhookApp } from "./webhook/app.ts";

export type Gateway = {
  /** Slack に投稿する口（Slack の設定が無ければ null） */
  poster: SlackPoster | null;
  slackConnected: () => boolean;
  jobs: () => ScheduledJob[];
  /** 受け始める。Socket Mode で Slack につながらなかったら onSlackDown を呼んで続ける */
  start: (onSlackDown: () => void) => Promise<void>;
  stop: () => Promise<void>;
};

/**
 * 受け口（Slack・定期実行・Webhook）をまとめる。どれも Job にして queue に積むだけで、ワークフローは動かさない。
 * reservedPorts は同じプロセスで開くほかのポート（Slack の HTTP と Webhook はそれと別にする）
 */
export function createGateway(
  store: WorkflowStore,
  queue: JobQueue,
  reservedPorts: number[],
): Gateway {
  const webhookPort = positiveIntEnv("WEBHOOK_PORT");
  if (webhookPort !== undefined && reservedPorts.includes(webhookPort)) {
    throw new Error(`WEBHOOK_PORT（${webhookPort}）は画面の PORT と別のポートにする`);
  }
  const slackConfig = slackConfigFromEnv(process.env, [
    ...reservedPorts,
    ...(webhookPort === undefined ? [] : [webhookPort]),
  ]);
  const bolt = slackConfig.ok ? createBoltApp(slackConfig.config) : null;
  // 定期実行を Cloud Scheduler など外から起こすなら、この中では登録しない
  const scheduler = booleanEnv("EXTERNAL_SCHEDULER") ? null : new Scheduler(queue);
  let connected = false;
  let webhookServer: Server | null = null;

  async function start(onSlackDown: () => void): Promise<void> {
    if (scheduler !== null) {
      await scheduleFromStore(scheduler, store);
    }
    if (webhookPort !== undefined) {
      const hostname = process.env.WEBHOOK_HOST ?? "127.0.0.1";
      const app = createWebhookApp({ store, queue, env: workflowEnv(process.env) });
      webhookServer = serve({ fetch: app.fetch, port: webhookPort, hostname }) as Server;
      console.info(`[webhook] http://${hostname}:${webhookPort}/webhooks/<workflow-id> で受ける`);
    }
    if (bolt === null) {
      const missing = slackConfig.ok ? [] : slackConfig.missing;
      console.warn(`[slack] ${missing.join(" / ")} が無いので Slack にはつながない`);
      return;
    }
    registerHandlers(bolt.app, store, queue);
    try {
      console.info(`[slack] ${await bolt.start()}`);
      connected = true;
    } catch (error) {
      // HTTP では受け口が開かないまま動き続けると Slack からのリクエストが全部落ちるので、起動を止めて基盤に再起動させる
      if (slackConfig.ok && slackConfig.config.mode === "http") {
        throw error;
      }
      onSlackDown();
      console.error("[slack] 接続できなかった:", error);
    }
  }

  return {
    poster: bolt?.poster ?? null,
    slackConnected() {
      return connected;
    },
    jobs() {
      return scheduler?.jobs() ?? [];
    },
    start,
    async stop() {
      scheduler?.stop();
      webhookServer?.close();
      if (connected) {
        await bolt?.app.stop();
      }
    },
  };
}
