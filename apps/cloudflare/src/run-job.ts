import type { WorkflowStep } from "cloudflare:workers";
import { booleanEnv } from "@tasuki/core/env.ts";
import { failedRun } from "@tasuki/core/jobs/failed-run.ts";
import { createJobHandler } from "@tasuki/core/jobs/handle-job.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { createWorkerRuntime } from "@tasuki/worker/runtime.ts";
import { slackPoster } from "@tasuki/worker/slack-poster.ts";
import { d1History } from "./history-d1.ts";
import type { TasukiEnv } from "./platform.ts";
import type { InstanceJob } from "./queue.ts";
import { runSteps } from "./run-steps.ts";
import { RECORD, RUN_ONCE } from "./step-config.ts";
import { stepStarts } from "./step-starts.ts";

/**
 * Job を 1 つ動かす。時間切れや Worker の再起動で途中で切れると、エンジンは履歴を残せないので、
 * 失敗したことだけをここで残す。ワークフローの失敗では instance は完了になり、step の戻り値と履歴・ログに失敗が出る。
 * instance がエラーになるのは、途中で切れたときだけ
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
  const starts = stepStarts(env.DB, job.id);
  const startedAt = new Date().toISOString();
  // 履歴に残す、動かした版。違う版でも動かす設定なら、動き出すまで分からない
  let version = (process.env.RUN_OTHER_VERSION ?? "") === "" ? job.version : undefined;
  try {
    const context = { store, history, starts, slack: poster };
    if (durable === true && (await runSteps(job, step, context))) {
      return;
    }
    await step.do("run", RUN_ONCE, async function () {
      // やり直しを 0 回にしても、Workflows が落ちて起き直すと、終わっていない step はもう一度呼ばれる
      await starts.prepare();
      if (!(await starts.mark("run"))) {
        throw new Error("前に動かし始めている。投稿などが重ならないよう、動かし直さない");
      }
      // 環境変数の書き間違いで投げたときも、下で失敗として残す
      const { run } = createWorkerRuntime(store, history, function slack() {
        return poster;
      });
      const result = await createJobHandler({
        store,
        run(workflow, trigger, options) {
          version = workflow.version;
          return run(workflow, trigger, options);
        },
        history,
        fetch,
        runOtherVersion: booleanEnv("RUN_OTHER_VERSION"),
      })(job);
      return result?.cause ?? result?.status ?? "skipped";
    });
  } catch (error) {
    const message = `途中で切れた: ${(error as Error).message}`;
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
