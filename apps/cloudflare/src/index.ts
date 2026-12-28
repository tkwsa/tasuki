// Cloudflare Workers の入口。`tasuki build-cloudflare` が作る worker.js から使う
import { WorkflowEntrypoint, type WorkflowStep } from "cloudflare:workers";
import type { Job } from "@tasuki/core/jobs/job.ts";
import type { ExecutionContext, TasukiEnv } from "./platform.ts";
import { createReceiver } from "./receiver.ts";
import { runJob } from "./run-job.ts";
import { dueJobs, enqueueScheduled } from "./schedule.ts";
import { staticStore } from "./static-store.ts";

/** 同梱した定義（id → YAML）から、Worker の受け口と、Job を動かす Workflows のクラスを作る */
export function createTasuki(sources: Record<string, string>) {
  const store = staticStore(sources);

  class JobWorkflow extends WorkflowEntrypoint<TasukiEnv> {
    async run(event: { payload: Job }, step: WorkflowStep): Promise<void> {
      await runJob(this.env, store, event.payload, step);
    }
  }

  const handler = {
    async fetch(request: Request, env: TasukiEnv, ctx: ExecutionContext): Promise<Response> {
      const queue = {
        async enqueue(job: Job) {
          await env.JOBS.create({ params: job });
        },
      };
      const response = Promise.resolve(createReceiver(env, store, queue).fetch(request));
      // Slack が 3 秒で切断しても積み終える（その送り直しは、最初の配信が動いている前提で捨てるため）
      ctx.waitUntil(response);
      return response;
    },
    async scheduled(event: { scheduledTime: number }, env: TasukiEnv): Promise<void> {
      await enqueueScheduled(env.JOBS, dueJobs(await store.workflows(), event.scheduledTime));
    },
  };

  return { JobWorkflow, handler };
}
