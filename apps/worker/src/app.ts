import {
  type Job,
  parseJob,
  type ReceivedJob,
  WORKER_TOKEN_HEADER,
} from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import { logEvent } from "@tasuki/core/log.ts";
import { safeEqual } from "@tasuki/core/safe-equal.ts";
import { Hono } from "hono";

/**
 * id の無い Job に id を付ける。Cloud Scheduler は 1 回の予定ごとに同じヘッダーを付けて送り直すので、それで見分ける。
 * ほかから届いたものは見分けられないので、毎回別の Job として動かす
 */
async function withId(
  job: ReceivedJob,
  header: (name: string) => string | undefined,
): Promise<Job> {
  const time = header("x-cloudscheduler-scheduletime");
  const event =
    time === undefined ? undefined : `${header("x-cloudscheduler-jobname") ?? ""} ${time}`;
  return { ...job, id: job.id ?? (await jobId(job.source, event, job.workflowId)) };
}

/**
 * POST /jobs で Job を受けて、動かし終えてから応答する（Cloud Tasks は応答までを 1 件の処理とみなす）。
 * ワークフローが失敗しても 200 を返す。失敗は実行の結果で、送り直すと副作用が重なるため
 */
export function createWorkerApp(handle: (job: Job) => Promise<unknown>, token: string): Hono {
  const app = new Hono();
  app.get("/healthz", function (c) {
    return c.text("ok");
  });
  app.post("/jobs", async function (c) {
    if (!safeEqual(c.req.header(WORKER_TOKEN_HEADER), token)) {
      logEvent("error", "request.rejected", { source: "worker", reason: "bad token" });
      return c.json({ error: "unauthorized" }, 401);
    }
    const job = parseJob(
      await c.req.json().catch(function () {
        return null;
      }),
    );
    if (job === null) {
      logEvent("error", "request.rejected", { source: "worker", reason: "bad job" });
      return c.json({ error: "bad job" }, 400);
    }
    await handle(
      await withId(job, function header(name) {
        return c.req.header(name);
      }),
    );
    return c.json({ status: "done" });
  });
  return app;
}
