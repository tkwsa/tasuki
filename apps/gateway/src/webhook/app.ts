import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { JsonValue } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { queuedVersion } from "@tasuki/core/workflow/version.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { github } from "./github.ts";
import { acceptsEvent, type WebhookProvider } from "./provider.ts";

const PROVIDERS: Record<string, WebhookProvider> = { github };

// Job に payload を丸ごと載せて積むので、Cloud Tasks のタスクの上限（1 MB、base64 で約 1.33 倍になる）に収まる大きさで切る
const MAX_BODY_BYTES = 512 * 1024;

type Deps = {
  store: Pick<WorkflowStore, "workflow">;
  queue: JobQueue;
  /** 署名の鍵を引く環境変数（WEBHOOK_SECRET_ か WF_ で始まるもの） */
  env: Record<string, string>;
};

/**
 * POST /webhooks/<workflow-id> で外のサービスの配信を受け、署名を確かめて Job にして積む。
 * 署名の鍵が無い・合わないものは動かさない（鍵の無い Webhook は作れない）
 */
export function createWebhookApp(deps: Deps): Hono {
  const app = new Hono();
  app.post("/webhooks/:id", bodyLimit({ maxSize: MAX_BODY_BYTES }), async function (c) {
    const workflow = await deps.store.workflow(c.req.param("id"));
    if (workflow === null || workflow.trigger.type !== "webhook") {
      return c.json({ error: "not found" }, 404);
    }
    const { trigger } = workflow;
    const rejected = { workflowId: workflow.id, source: "webhook" };
    const secret = deps.env[trigger.secretEnv];
    if (secret === undefined || secret === "") {
      const reason = `${trigger.secretEnv} が無い`;
      logEvent("error", "request.rejected", { ...rejected, reason });
      return c.json({ error: "not configured" }, 503);
    }
    const provider = PROVIDERS[trigger.provider];
    const body = await c.req.text();
    if (provider === undefined || !provider.verify(body, c.req.raw.headers, secret)) {
      logEvent("warn", "request.rejected", { ...rejected, reason: "bad signature" });
      return c.json({ error: "bad signature" }, 401);
    }
    let payload: JsonValue;
    try {
      payload = JSON.parse(body) as JsonValue;
    } catch {
      return c.json({ error: "body is not JSON" }, 400);
    }
    const input = provider.toInput(c.req.raw.headers, payload);
    // ping（登録したときの確かめ）と、受けないイベントは動かさずに 2xx を返す（送り直させない）
    if (provider.isPing(c.req.raw.headers) || !acceptsEvent(trigger, input)) {
      return c.json({ status: "ignored" }, 202);
    }
    // 積めなければ投げて 500 を返す。同じ配信をもう一度送れば積み直せる
    const status = await deps.queue.enqueue({
      id: await jobId("webhook", provider.deliveryId(c.req.raw.headers), workflow.id),
      workflowId: workflow.id,
      ...queuedVersion(workflow),
      trigger: input,
      source: "webhook",
    });
    return c.json({ status }, 202);
  });
  return app;
}
