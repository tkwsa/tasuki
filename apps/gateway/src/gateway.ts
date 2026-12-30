import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { assertDistinctPorts, booleanEnv, portEnv } from "@tasuki/core/env.ts";
import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { loggedQueue } from "@tasuki/core/jobs/logged-queue.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { SlackPoster } from "@tasuki/core/workflow/engine.ts";
import type { ApprovalInbox } from "@tasuki/core/workflow/memory-approvals.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { webhookEnv } from "@tasuki/core/workflow-env.ts";
import { type ScheduledJob, Scheduler, scheduleFromStore } from "./scheduler.ts";
import { approvalClick } from "./slack/approval-click.ts";
import { createBoltApp } from "./slack/bolt.ts";
import { slackConfigFromEnv } from "./slack/config.ts";
import { registerHandlers } from "./slack/handlers.ts";
import { createWebhookApp } from "./webhook/app.ts";

export type Gateway = {
  /** Slack に投稿する口（Slack の設定が無い・Socket Mode でつながらなかったときは null） */
  poster: () => SlackPoster | null;
  slackConnected: () => boolean;
  jobs: () => ScheduledJob[];
  /** 受け始める。Socket Mode で Slack につながらなくても、ほかの受け口は続ける */
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

/**
 * 受け口（Slack・定期実行・Webhook）をまとめる。どれも Job にして jobQueue に積むだけで、ワークフローは動かさない。
 * otherPorts は同じプロセスで開くほかのポート（名前 → 番号）。Slack の HTTP と Webhook はどれとも別にする。
 * approvals は、承認を待つ実行が同じプロセスで動くときだけ渡す
 */
export function createGateway(
  store: WorkflowStore,
  jobQueue: JobQueue,
  otherPorts: Record<string, number>,
  approvals?: ApprovalInbox,
): Gateway {
  const queue = loggedQueue(jobQueue);
  const webhookPort = portEnv("WEBHOOK_PORT");
  const slackConfig = slackConfigFromEnv(process.env);
  const slackPort =
    slackConfig.ok && slackConfig.config.mode === "http" ? slackConfig.config.port : undefined;
  assertDistinctPorts({ ...otherPorts, SLACK_PORT: slackPort, WEBHOOK_PORT: webhookPort });
  const bolt = slackConfig.ok ? createBoltApp(slackConfig.config) : null;
  // 定期実行を Cloud Scheduler など外から起こすなら、この中では登録しない
  const scheduler = booleanEnv("EXTERNAL_SCHEDULER") ? null : new Scheduler(queue);
  let connected = false;
  let slackDown = false;
  let webhookServer: Server | null = null;

  async function start(): Promise<void> {
    if (scheduler !== null) {
      await scheduleFromStore(scheduler, store);
    }
    if (webhookPort !== undefined) {
      const hostname = process.env.WEBHOOK_HOST ?? "127.0.0.1";
      const app = createWebhookApp({ store, queue, env: webhookEnv(process.env) });
      webhookServer = serve({ fetch: app.fetch, port: webhookPort, hostname }) as Server;
      console.info(`[webhook] http://${hostname}:${webhookPort}/webhooks/<workflow-id> で受ける`);
    }
    if (bolt === null) {
      const missing = slackConfig.ok ? [] : slackConfig.missing;
      console.warn(`[slack] ${missing.join(" / ")} が無いので Slack にはつながない`);
      return;
    }
    const onClick = approvals === undefined ? undefined : approvalClick(approvals, fetch);
    registerHandlers(bolt.app, store, queue, onClick);
    try {
      console.info(`[slack] ${await bolt.start()}`);
      connected = true;
    } catch (error) {
      // HTTP では受け口が開かないまま動き続けると Slack からのリクエストが全部落ちるので、起動を止めて基盤に再起動させる
      if (slackConfig.ok && slackConfig.config.mode === "http") {
        throw error;
      }
      slackDown = true;
      logEvent("error", "slack.connect_failed", { error: (error as Error).message });
    }
  }

  return {
    poster() {
      return slackDown ? null : (bolt?.poster ?? null);
    },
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
