import type { WorkflowStep } from "cloudflare:workers";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import type { Job } from "@tasuki/core/jobs/job.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";
import { slackPoster } from "@tasuki/worker/slack-poster.ts";
import { d1History } from "./history-d1.ts";
import type { TasukiEnv } from "./platform.ts";

// 途中で落ちても動かし直さない（投稿などの副作用が重なるため）
const RUN_ONCE = { retries: { limit: 0, delay: 0 }, timeout: "6 hours" };
const RECORD = { retries: { limit: 3, delay: 1000 }, timeout: "1 minute" };

/**
 * Job を 1 つ動かす。時間切れや Worker の再起動で途中で切れると、エンジンは履歴を残せないので、
 * 失敗したことだけをここで残す
 */
export async function runJob(
  env: TasukiEnv,
  store: Pick<WorkflowStore, "workflow">,
  job: Job,
  step: WorkflowStep,
): Promise<void> {
  const history = d1History(env.DB);
  const token = env.SLACK_BOT_TOKEN ?? "";
  const poster = token === "" ? null : slackPoster(token, fetch);
  const { run } = createWorkerRuntime(store, history, function slack() {
    return poster;
  });
  const handle = createJobHandler({ store, run, fetch });
  const startedAt = new Date().toISOString();
  try {
    await step.do("run", RUN_ONCE, async function () {
      return (await handle(job))?.status ?? "missing";
    });
  } catch (error) {
    const message = `途中で切れた: ${(error as Error).message}`;
    console.error(`[run] ${job.workflowId} ${message}`);
    await step.do("record-failure", RECORD, async function () {
      await history.add({
        id: crypto.randomUUID(),
        workflowId: job.workflowId,
        workflowName: (await store.workflow(job.workflowId))?.name ?? job.workflowId,
        mode: "live",
        source: job.source,
        status: "failed",
        startedAt,
        finishedAt: new Date().toISOString(),
        trigger: job.trigger,
        steps: [],
        error: { stepId: "-", message },
      });
      return "recorded";
    });
    throw error;
  }
}
