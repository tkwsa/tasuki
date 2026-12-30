// Cloudflare Workers の入口。`tasuki build-cloudflare` が作る worker.js から使う
import { WorkflowEntrypoint, type WorkflowStep } from "cloudflare:workers";
import { booleanEnv } from "@tasuki/core/env.ts";
import { loggedQueue } from "@tasuki/core/jobs/logged-queue.ts";
import { configureLogsFromEnv } from "@tasuki/core/log-env.ts";
import type { ExecutionContext, TasukiEnv } from "./platform.ts";
import { type InstanceJob, workflowsQueue } from "./queue.ts";
import { createReceiver } from "./receiver.ts";
import { runJob } from "./run-job.ts";
import { dueJobs, enqueueDue } from "./schedule.ts";
import { staticStore } from "./static-store.ts";

// Workers Logs は JSON の行を列に分けるので、id や status で絞れる
function setUpLogs(): void {
  configureLogsFromEnv(process.env, "json");
}

function jobsQueue(env: TasukiEnv) {
  return workflowsQueue(env.JOBS, booleanEnv("DURABLE_STEPS"));
}

/** 同梱した定義（id → YAML）から、Worker の受け口と、Job を動かす Workflows のクラスを作る */
export function createTasuki(sources: Record<string, string>) {
  const store = staticStore(sources);

  class JobWorkflow extends WorkflowEntrypoint<TasukiEnv> {
    async run(event: { payload: InstanceJob }, step: WorkflowStep): Promise<void> {
      setUpLogs();
      await runJob(this.env, store, event.payload, step);
    }
  }

  const handler = {
    async fetch(request: Request, env: TasukiEnv, ctx: ExecutionContext): Promise<Response> {
      setUpLogs();
      const queue = loggedQueue(jobsQueue(env));
      const response = Promise.resolve(createReceiver(env, store, queue).fetch(request));
      // Slack が 3 秒で切断しても積み終える（送り直しも届くが、同じ id なので重ならない）
      ctx.waitUntil(response);
      return response;
    },
    async scheduled(event: { scheduledTime: number }, env: TasukiEnv): Promise<void> {
      setUpLogs();
      await enqueueDue(
        loggedQueue(jobsQueue(env)),
        await dueJobs(await store.workflows(), event.scheduledTime),
      );
    },
  };

  return { JobWorkflow, handler };
}
