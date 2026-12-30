// Cloudflare Workers の入口。`tasuki build-cloudflare` が作る worker.js から使う
import { WorkflowEntrypoint, type WorkflowStep } from "cloudflare:workers";
import { loggedQueue } from "@tasuki/core/jobs/logged-queue.ts";
import { configureLogsFromEnv } from "@tasuki/core/log-env.ts";
import { needsDurable } from "@tasuki/core/workflow/engine.ts";
import type { ExecutionContext, TasukiEnv } from "./platform.ts";
import { type InstanceJob, workflowsQueue } from "./queue.ts";
import { createReceiver } from "./receiver.ts";
import { runJob } from "./run-job.ts";
import { dueJobs, enqueueDue } from "./schedule.ts";
import { staticStore } from "./static-store.ts";
import { trimStarts } from "./step-starts.ts";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// Workers Logs は JSON の行を列に分けるので、id や status で絞れる
function setUpLogs(): void {
  configureLogsFromEnv(process.env, "json");
}

/** 同梱した定義（id → YAML）から、Worker の受け口と、Job を動かす Workflows のクラスを作る */
export function createTasuki(sources: Record<string, string>) {
  const store = staticStore(sources);

  function jobsQueue(env: TasukiEnv) {
    return workflowsQueue(env.JOBS, async function isDurable({ workflowId }) {
      const workflow = await store.workflow(workflowId);
      // 人の承認を待つものは、設定によらず、落ちても続きから待てる動かし方にする
      return process.env.DURABLE_STEPS === "true" || (workflow !== null && needsDurable(workflow));
    });
  }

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
      if (event.scheduledTime % DAY_MS < MINUTE_MS) {
        await trimStarts(env.DB);
      }
      await enqueueDue(
        loggedQueue(jobsQueue(env)),
        await dueJobs(await store.workflows(), event.scheduledTime),
      );
    },
  };

  return { JobWorkflow, handler };
}
