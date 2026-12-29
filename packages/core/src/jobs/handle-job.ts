import type { RunResult } from "../workflow/engine.ts";
import type { Runner } from "../workflow/runner.ts";
import type { WorkflowStore } from "../workflow/store.ts";
import type { ClaimJob } from "./claims-sqlite.ts";
import type { Job } from "./job.ts";
import { failureReplies } from "./replies.ts";

// 失敗を返してよい先。積まれた内容が偽物でも、ほかの宛先へは送らない
const REPLY_URL_PREFIX = "https://hooks.slack.com/";

type Deps = {
  store: Pick<WorkflowStore, "workflow">;
  run: Runner;
  fetch: typeof fetch;
  /** 同じ Job を二度動かさないための確かめ。キューが同じ Job を 1 回しか渡さないなら要らない */
  claim?: ClaimJob;
};

/**
 * キューから届いた 1 件を動かす。定義はそのとき保存されているものを読み、無ければ動かさずに null を返す。
 * 動かす前に claim で id を押さえるので、途中で落ちた Job が届き直しても動かし直さない（投稿などの副作用が重なるため）。
 * replyUrl があれば、失敗を本人に返す（onError が知らせ終えた失敗は返さない）
 */
export function createJobHandler(deps: Deps): (job: Job) => Promise<RunResult | null> {
  // Cloudflare Workers の fetch は、オブジェクトのメソッドとして呼ぶと失敗する
  const { fetch: send } = deps;
  return async function handle(job) {
    const workflow = await deps.store.workflow(job.workflowId);
    if (workflow === null) {
      console.warn(`[job] ${job.workflowId} が無いか読めないので動かさない（${job.source}）`);
      return null;
    }
    if (deps.claim !== undefined && !(await deps.claim(job.id))) {
      console.info(`[job] ${job.id} はもう動かしたので飛ばす（${job.source}）`);
      return null;
    }
    const run = await deps.run(workflow, job.trigger, { mode: "live", source: job.source });
    if (job.replyUrl?.startsWith(REPLY_URL_PREFIX) === true) {
      for (const text of failureReplies([run])) {
        // 返せなくても投げない（Job の失敗にすると、キューが送り直してワークフローがもう一度動く）
        await send(job.replyUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ response_type: "ephemeral", text }),
        }).catch(function report(error: unknown) {
          console.error(`[job] ${job.workflowId} の失敗を返せなかった:`, error);
        });
      }
    }
    return run;
  };
}
