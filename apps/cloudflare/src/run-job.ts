import type { WorkflowStep } from "cloudflare:workers";
import { booleanEnv } from "@tasuki/core/env.ts";
import { failedRun } from "@tasuki/core/jobs/failed-run.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";
import { slackPoster } from "@tasuki/worker/slack-poster.ts";
import { d1Batch } from "./d1-batch.ts";
import { d1History } from "./history-d1.ts";
import type { TasukiEnv } from "./platform.ts";
import type { InstanceJob } from "./queue.ts";
import { runSteps } from "./run-steps.ts";
import { RECORD, RUN_ONCE, STARTED_BEFORE } from "./step-config.ts";
import { RUN, stepStarts } from "./step-starts.ts";

/**
 * Job を 1 つ動かす。時間切れや Worker の再起動で途中で切れると、エンジンは履歴を残せないので、
 * 失敗したことだけをここで残す。ワークフローの失敗では instance は完了になり、step の戻り値と履歴・ログに失敗が出る。
 * instance がエラーになるのは、途中で切れたか、動かせなかったとき
 */
export async function runJob(
  env: TasukiEnv,
  store: Pick<WorkflowStore, "workflow">,
  { durable, ...job }: InstanceJob,
  step: WorkflowStep,
): Promise<void> {
  const history = d1History(env.DB);
  const token = env.SLACK_BOT_TOKEN ?? "";
  const poster = token === "" ? null : slackPoster(token, fetch);
  function slack() {
    return poster;
  }
  const starts = stepStarts(env.DB, job.id);
  const sql = d1Batch(env.DB);
  let startedAt = new Date().toISOString();
  let problem: string | undefined;
  // 履歴に残す、動かした版。違う版でも動かす設定なら、動き出すまで分からない
  let version = (process.env.RUN_OTHER_VERSION ?? "") === "" ? job.version : undefined;
  try {
    const context = { store, history, starts, slack, sql };
    if (durable === true && (await runSteps(job, step, context))) {
      return;
    }
    await step.do("run", RUN_ONCE, async function () {
      // 環境変数の書き間違いで投げたときも、下で失敗として残す。直せば動かせるよう、印より先に確かめる
      const { run } = createWorkerRuntime(store, history, slack, sql);
      const runOtherVersion = booleanEnv("RUN_OTHER_VERSION");
      // やり直しを 0 回にしても、Workflows が落ちて起き直すと、終わっていない step はもう一度呼ばれる
      const mark = await starts.mark(RUN).catch(function notRun(error: unknown): never {
        problem = `始める印を残せなかったので、動かさなかった: ${(error as Error).message}`;
        throw error;
      });
      if (!mark.first) {
        ({ startedAt } = mark);
        throw new Error(STARTED_BEFORE);
      }
      const result = await createJobHandler({
        store,
        run(workflow, trigger, options) {
          version = workflow.version;
          return run(workflow, trigger, options);
        },
        history,
        fetch,
        runOtherVersion,
      })(job);
      return result?.cause ?? result?.status ?? "skipped";
    });
  } catch (error) {
    const message = problem ?? `途中で切れた: ${(error as Error).message}`;
    const { id: runId, workflowId, source } = job;
    logEvent("error", "run.interrupted", { runId, workflowId, source, error: message });
    await step.do("record-failure", RECORD, async function () {
      const workflowName = (await store.workflow(workflowId))?.name;
      // 結果を残し終えてから切れることもあるので、残っている結果は書き換えない
      await history.addIfMissing(
        failedRun(job, "interrupted", message, { startedAt, workflowName, version }),
      );
      return "recorded";
    });
    throw error;
  }
}
