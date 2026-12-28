// Cloudflare Workers の入口。`tasuki build-cloudflare` が作る worker.js から使う
import { WorkflowEntrypoint, type WorkflowStep } from "cloudflare:workers";
import { workflowEnv } from "@tasuki/core/env.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import type { Job, JobQueue } from "@tasuki/core/jobs/job.ts";
import { createDispatch } from "@tasuki/gateway/slack/dispatch.ts";
import { createSlackHttpApp } from "@tasuki/gateway/slack/http.ts";
import { createWebhookApp } from "@tasuki/gateway/webhook/app.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";
import { slackPoster } from "@tasuki/worker/slack-poster.ts";
import { Hono } from "hono";
import { fetchBotId } from "./bot-id.ts";
import { d1History } from "./history-d1.ts";
import type { TasukiEnv } from "./platform.ts";
import { dueJobs } from "./schedule.ts";
import { staticStore } from "./static-store.ts";

// 途中で落ちても動かし直さない（投稿などの副作用が重なるため）。wait の上限（1 時間）より長く待つ
const RUN_ONCE = { retries: { limit: 0, delay: 0 }, timeout: "2 hours" };

function jobsQueue(env: TasukiEnv): JobQueue {
  return {
    async enqueue(job) {
      await env.JOBS.create({ params: job });
    },
  };
}

/** 同梱した定義（id → YAML）から、Worker の受け口と、Job を動かす Workflows のクラスを作る */
export function createTasuki(sources: Record<string, string>) {
  const store = staticStore(sources);

  class JobWorkflow extends WorkflowEntrypoint<TasukiEnv> {
    async run(event: { payload: Job }, step: WorkflowStep): Promise<void> {
      const { env } = this;
      const token = env.SLACK_BOT_TOKEN ?? "";
      const poster = token === "" ? null : slackPoster(token, fetch);
      const { run } = createWorkerRuntime(store, d1History(env.DB), function slack() {
        return poster;
      });
      const handle = createJobHandler({ store, run, fetch });
      await step.do("run", RUN_ONCE, async function () {
        return (await handle(event.payload))?.status ?? "missing";
      });
    }
  }

  const handler = {
    async fetch(request: Request, env: TasukiEnv): Promise<Response> {
      const queue = jobsQueue(env);
      const app = new Hono();
      app.route("/", createWebhookApp({ store, queue, env: workflowEnv(process.env) }));
      const signingSecret = env.SLACK_SIGNING_SECRET ?? "";
      if (signingSecret !== "") {
        const dispatch = createDispatch(store, queue, async function allowBotRun(key) {
          return (await env.BOT_RUNS.limit({ key })).success;
        });
        const botId = function () {
          return fetchBotId(env.SLACK_BOT_TOKEN ?? "", fetch);
        };
        app.route("/", createSlackHttpApp({ signingSecret, dispatch, botId }));
      }
      return app.fetch(request);
    },
    async scheduled(event: { scheduledTime: number }, env: TasukiEnv): Promise<void> {
      const queue = jobsQueue(env);
      const jobs = dueJobs(await store.workflows(), event.scheduledTime);
      // 1 件が積めなくても、ほかは積む
      for (const result of await Promise.allSettled(jobs.map(queue.enqueue))) {
        if (result.status === "rejected") {
          console.error("[schedule] 積めなかった:", result.reason);
        }
      }
    },
  };

  return { JobWorkflow, handler };
}
