import { logEvent } from "../log.ts";
import type { RunResult } from "../workflow/engine.ts";
import type { RunHistory } from "../workflow/history.ts";
import { recordRun } from "../workflow/run-record.ts";
import type { Runner } from "../workflow/runner.ts";
import type { Workflow } from "../workflow/schema.ts";
import type { WorkflowStore } from "../workflow/store.ts";
import type { ClaimJob } from "./claims-sqlite.ts";
import { failedRun } from "./failed-run.ts";
import type { Job } from "./job.ts";
import { checkDefinition } from "./job-problem.ts";
import { failureReplies } from "./replies.ts";

// 失敗を返してよい先。積まれた内容が偽物でも、ほかの宛先へは送らない
const REPLY_URL_PREFIX = "https://hooks.slack.com/";

type Deps = {
  store: Pick<WorkflowStore, "workflow">;
  run: Runner;
  /** run が使うものと同じ履歴。動かせなかった Job もここに残す */
  history: Pick<RunHistory, "add">;
  fetch: typeof fetch;
  /** 同じ Job を二度動かさないための確かめ。キューが同じ Job を 1 回しか渡さないなら要らない */
  claim?: ClaimJob;
  /** true なら、積んだあとに定義が変わっていても、今の定義で動かす。既定は動かさずに失敗にする */
  runOtherVersion?: boolean;
};

/**
 * キューから届いた 1 件を動かす。定義はそのとき保存されているものを読み、無いか、積んだときと版が違えば、失敗として履歴に残す。
 * もう動かした Job なら null を返す。
 * 動かす前に claim で id を押さえるので、途中で落ちた Job が届き直しても動かし直さない（投稿などの副作用が重なるため）。
 * replyUrl があれば、失敗を本人に返す（onError が知らせ終えた失敗は返さない）
 */
export function createJobHandler(deps: Deps): (job: Job) => Promise<RunResult | null> {
  // Cloudflare Workers の fetch は、オブジェクトのメソッドとして呼ぶと失敗する
  const { fetch: send } = deps;
  async function start(job: Job, workflow: Workflow | null): Promise<RunResult> {
    const checked = checkDefinition(job, workflow, deps.runOtherVersion ?? false);
    if (checked.ok) {
      const options = { id: job.id, mode: "live", source: job.source } as const;
      return deps.run(checked.workflow, job.trigger, options);
    }
    const startedAt = new Date().toISOString();
    const run = failedRun(job, checked.cause, checked.message, {
      startedAt,
      workflowName: workflow?.name,
      version: job.version,
    });
    await recordRun(deps.history, run);
    return run;
  }

  return async function handle(job) {
    const { id, source, workflowId } = job;
    // 読み込みの一時的な失敗なら、投げてキューに送り直させる。id を押さえた後だと、届き直しても動かなくなる
    const workflow = await deps.store.workflow(workflowId);
    if (deps.claim !== undefined && !(await deps.claim(id))) {
      logEvent("info", "job.already_ran", { jobId: id, workflowId, source });
      return null;
    }
    const run = await start(job, workflow);
    if (job.replyUrl?.startsWith(REPLY_URL_PREFIX) === true) {
      for (const text of failureReplies([run])) {
        // 返せなくても投げない（Job の失敗にすると、キューが送り直してワークフローがもう一度動く）
        await send(job.replyUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ response_type: "ephemeral", text }),
        }).catch(function report(error: unknown) {
          const { message } = error as Error;
          logEvent("error", "job.reply_failed", { jobId: id, workflowId, source, error: message });
        });
      }
    }
    return run;
  };
}
