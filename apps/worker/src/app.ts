import { timingSafeEqual } from "node:crypto";
import { WORKER_TOKEN_HEADER } from "@tasuki/core/jobs/cloud-tasks.ts";
import { type Job, parseJob } from "@tasuki/core/jobs/job.ts";
import { Hono } from "hono";

function sameToken(actual: string | undefined, expected: string): boolean {
  const a = Buffer.from(actual ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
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
    if (!sameToken(c.req.header(WORKER_TOKEN_HEADER), token)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    const job = parseJob(
      await c.req.json().catch(function () {
        return null;
      }),
    );
    if (job === null) {
      return c.json({ error: "bad job" }, 400);
    }
    await handle(job);
    return c.json({ status: "done" });
  });
  return app;
}
