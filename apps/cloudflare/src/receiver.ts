import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { webhookEnv } from "@tasuki/core/workflow-env.ts";
import { createDispatch } from "@tasuki/gateway/slack/dispatch.ts";
import { createSlackHttpApp } from "@tasuki/gateway/slack/http.ts";
import { createWebhookApp } from "@tasuki/gateway/webhook/app.ts";
import { Hono } from "hono";
import { fetchBotId } from "./bot-id.ts";
import type { TasukiEnv } from "./platform.ts";

/** Slack（/slack/events）と Webhook（/webhooks/<id>）の受け口。どちらも署名を確かめてから積む */
export function createReceiver(
  env: TasukiEnv,
  store: Pick<WorkflowStore, "workflow" | "workflows">,
  queue: JobQueue,
): Hono {
  const app = new Hono();
  app.route("/", createWebhookApp({ store, queue, env: webhookEnv(process.env) }));
  const signingSecret = env.SLACK_SIGNING_SECRET ?? "";
  if (signingSecret === "") {
    app.post("/slack/events", function (c) {
      const reason = "SLACK_SIGNING_SECRET が無い";
      logEvent("error", "request.rejected", { source: "slack", reason });
      return c.json({ error: "not configured" }, 503);
    });
    return app;
  }
  const dispatch = createDispatch(store, queue, async function allowBotRun(key) {
    return (await env.BOT_RUNS.limit({ key })).success;
  });
  const botId = function () {
    return fetchBotId(env.SLACK_BOT_TOKEN ?? "", fetch);
  };
  app.route("/", createSlackHttpApp({ signingSecret, dispatch, botId }));
  return app;
}
