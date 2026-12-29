import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { Job } from "../packages/core/src/jobs/job.ts";
import { loggedQueue } from "../packages/core/src/jobs/logged-queue.ts";
import { configureLogs, logEvent } from "../packages/core/src/log.ts";
import { configureLogsFromEnv } from "../packages/core/src/log-env.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { fakeDeps, load } from "./helpers.ts";

const env = {
  SLACK_BOT_TOKEN: "xoxb-secret-1",
  SLACK_APP_TOKEN: "xapp-secret-2",
  SLACK_SIGNING_SECRET: "signing-secret-3",
  ANTHROPIC_API_KEY: "sk-secret-4",
  WORKER_TOKEN: "worker-secret-5",
  WF_API_TOKEN: "wf secret/6",
};

afterEach(() => {
  configureLogs("text", {});
});

/** console に出た行を、重さ付きで集める */
const capture = (t: { mock: typeof import("node:test").mock }) => {
  const lines: [string, string][] = [];
  for (const level of ["info", "warn", "error"] as const) {
    t.mock.method(console, level, (line: string) => void lines.push([level, line]));
  }
  return lines;
};

describe("ログ", () => {
  it("手元では読める文、json では重さと項目を分けた 1 行で出す", (t) => {
    const lines = capture(t);
    logEvent("warn", "job.throttled", { workflowId: "wf", reason: "too many", cause: undefined });
    configureLogs("json", {});
    logEvent("warn", "job.throttled", { workflowId: "wf", reason: "too many" });
    assert.deepEqual(lines[0], ["warn", '[job.throttled] workflowId=wf reason="too many"']);
    assert.deepEqual(JSON.parse(lines[1]?.[1] ?? ""), {
      severity: "WARNING",
      event: "job.throttled",
      workflowId: "wf",
      reason: "too many",
    });
  });

  it("秘密の値は伏せ、長い文は切り、id は伏せ字の誤爆を受けない", (t) => {
    const lines = capture(t);
    for (const format of ["text", "json"] as const) {
      configureLogsFromEnv({ ...env, WF_NAME: "daily" }, format);
      const error = `${Object.values(env).join(" ")} ${encodeURIComponent(env.WF_API_TOKEN)}`;
      logEvent("error", "run.finished", { workflowId: "daily", error });
      logEvent("error", "run.finished", { workflowId: "daily", error: "x".repeat(5000) });
    }
    for (const [, line] of lines) {
      assert.doesNotMatch(line, /secret/);
      assert.match(line, /daily/);
      assert.ok(line.length < 700);
    }
  });

  it("LOG_FORMAT の書き間違いは起動を止める", () => {
    assert.throws(() => configureLogsFromEnv({ LOG_FORMAT: "yaml" }, "text"), /text か json/);
  });

  it("1 つの id で、積んでから終わるまでを追え、入力と出力は出さない", async (t) => {
    const lines = capture(t);
    configureLogsFromEnv(env, "json");
    const results = ["queued", "duplicate"] as const;
    let sent = 0;
    const queue = loggedQueue({
      enqueue: async () => {
        const result = results[sent];
        sent += 1;
        if (result === undefined) {
          throw new Error(`down ${env.WORKER_TOKEN}`);
        }
        return result;
      },
    });
    const job: Job = {
      id: "job-1",
      workflowId: "wf",
      trigger: { text: "private message" },
      source: "slack",
    };
    await queue.enqueue(job);
    await queue.enqueue(job);
    await assert.rejects(queue.enqueue(job), /down/);
    const failing = load("  - id: s\n    type: fail\n    message: broken {{ env.WF_API_TOKEN }}\n");
    const deps = { ...fakeDeps(), env: { WF_API_TOKEN: env.WF_API_TOKEN } };
    await createRunner(deps, new MemoryRunHistory())(failing, job.trigger, {
      id: job.id,
      mode: "live",
      source: "slack",
    });
    const events = lines.map(([level, line]) => ({ level, ...JSON.parse(line) }));
    assert.deepEqual(
      events.map(({ level, event, jobId, runId }) => [level, event, jobId ?? runId]),
      [
        ["info", "job.queued", "job-1"],
        ["info", "job.duplicate", "job-1"],
        ["error", "job.enqueue_failed", "job-1"],
        ["info", "run.started", "job-1"],
        ["error", "run.finished", "job-1"],
      ],
    );
    const last = events.at(-1);
    assert.deepEqual([last?.status, last?.stepId, last?.error], ["failed", "s", "broken ***"]);
    assert.doesNotMatch(JSON.stringify(lines), /private message|secret/);
  });
});
