import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { cloudTasksQueue, metadataAccessToken } from "../apps/gateway/src/queue/cloud-tasks.ts";
import { queueConfigFromEnv } from "../apps/gateway/src/queue/queue.ts";
import { claimOrRun, sqliteClaims } from "../packages/core/src/jobs/claims-sqlite.ts";
import { createJobHandler } from "../packages/core/src/jobs/handle-job.ts";
import { type Job, parseJob } from "../packages/core/src/jobs/job.ts";
import { jobId } from "../packages/core/src/jobs/job-id.ts";
import { memoryQueue } from "../packages/core/src/jobs/memory-queue.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { load } from "./helpers.ts";

const job: Job = { id: "job-1", workflowId: "wf", trigger: { text: "hi" }, source: "slack" };
const TOKEN = "t".repeat(32);

const recorder = (respond: () => Response = () => Response.json({})) => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const send = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, send };
};

describe("Job", () => {
  it("届いた本文の形を確かめる", () => {
    assert.deepEqual(parseJob(job), job);
    assert.deepEqual(
      parseJob({ ...job, replyUrl: "https://hooks.slack.com/x" })?.replyUrl,
      "https://hooks.slack.com/x",
    );
    assert.equal(parseJob({ ...job, source: "ui" }), null);
    assert.equal(parseJob({ ...job, trigger: [] }), null);
    assert.equal(parseJob(null), null);
    const { id: _id, ...withoutId } = job;
    assert.deepEqual(parseJob(withoutId), withoutId);
    assert.equal(parseJob({ ...job, id: "../x" }), null);
  });

  it("id は、同じイベントなら同じ、ワークフローか受け口が違えば別、識別子が無ければ毎回別", async () => {
    const id = await jobId("slack", "Ev1", "wf");
    assert.match(id, /^[0-9a-f]{32}-wf$/);
    assert.equal(await jobId("slack", "Ev1", "wf"), id);
    assert.notEqual(await jobId("slack", "Ev2", "wf"), id);
    assert.notEqual(await jobId("webhook", "Ev1", "wf"), id);
    assert.notEqual(await jobId("slack", "Ev1", "wf2"), id);
    assert.notEqual(await jobId("slack", undefined, "wf"), await jobId("slack", undefined, "wf"));
    assert.notEqual(await jobId("slack", "", "wf"), await jobId("slack", "", "wf"));
    assert.equal((await jobId("slack", "Ev1", "w".repeat(200))).length, 100);
  });

  it("memoryQueue は積んだらすぐ返し、動かすのはそのあと", async () => {
    const handled: Job[] = [];
    let release = () => {};
    const done = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queue = memoryQueue(async (received) => {
      handled.push(received);
      release();
    });
    await queue.enqueue(job);
    assert.equal(handled.length, 0);
    await done;
    assert.deepEqual(handled, [job]);
  });
});

describe("createJobHandler", () => {
  const workflow = load("  - id: s\n    type: template\n    text: x\n");
  const failed = { error: { stepId: "s", message: "boom" }, workflowName: "wf" } as RunResult;
  const store = { workflow: async (id: string) => (id === "wf" ? workflow : null) };

  it("定義が無ければ動かさず、理由付きの失敗を履歴に残して本人にも返す", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const { calls, send } = recorder();
    const history = new MemoryRunHistory();
    const handle = createJobHandler({ store, run: async () => failed, history, fetch: send });
    await handle({ ...job, workflowId: "nope", replyUrl: "https://hooks.slack.com/x" });
    const [run] = await history.list();
    assert.deepEqual(
      [run?.id, run?.workflowId, run?.status, run?.cause],
      ["job-1", "nope", "failed", "missing-definition"],
    );
    assert.match(String(calls[0]?.init?.body), /定義が無い/);
  });

  it("その時の定義で live として動かし、失敗は Slack の response_url にだけ返す", async () => {
    const { calls, send } = recorder();
    const runs: unknown[] = [];
    const handle = createJobHandler({
      store,
      run: async (_workflow, trigger, options) => {
        runs.push({ trigger, options });
        return failed;
      },
      history: new MemoryRunHistory(),
      fetch: send,
    });
    await handle({ ...job, replyUrl: "https://hooks.slack.com/commands/1" });
    await handle({ ...job, replyUrl: "https://example.com/steal" });
    assert.deepEqual(runs[0], {
      trigger: { text: "hi" },
      options: { id: "job-1", mode: "live", source: "slack" },
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://hooks.slack.com/commands/1");
    assert.match(String(calls[0]?.init?.body), /"response_type":"ephemeral".*boom/);
  });

  it("同じ id の Job は、同時に届いても 1 回だけ動かす", async (t) => {
    t.mock.method(console, "info", () => undefined);
    let runs = 0;
    const run = async () => {
      runs += 1;
      return failed;
    };
    const { send } = recorder();
    const claim = sqliteClaims(new DatabaseSync(":memory:"));
    const handle = createJobHandler({
      store,
      run,
      history: new MemoryRunHistory(),
      fetch: send,
      claim,
    });
    await Promise.all([handle(job), handle(job)]);
    assert.equal(runs, 1);
    await handle({ ...job, id: "job-2" });
    assert.equal(runs, 2);
  });

  it("定義を読めずに投げた Job は、届き直したら動かす", async () => {
    let reads = 0;
    const flaky = {
      workflow: async () => {
        reads += 1;
        if (reads === 1) {
          throw new Error("EMFILE");
        }
        return workflow;
      },
    };
    const handle = createJobHandler({
      store: flaky,
      run: async () => failed,
      history: new MemoryRunHistory(),
      fetch: recorder().send,
      claim: sqliteClaims(new DatabaseSync(":memory:")),
    });
    await assert.rejects(handle(job), /EMFILE/);
    assert.equal(await handle(job), failed);
  });

  it("claimOrRun は、確かめられないときは動かす", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const broken = claimOrRun(async () => {
      throw new Error("disk full");
    });
    assert.equal(await broken("a"), true);
    assert.equal(await claimOrRun(async () => false)("a"), false);
  });

  it("動かした Job の id は 7 日たったら忘れる", async () => {
    let now = 0;
    const claim = sqliteClaims(new DatabaseSync(":memory:"), () => now);
    assert.equal(await claim("a"), true);
    now = 6 * 24 * 60 * 60 * 1000;
    assert.equal(await claim("a"), false);
    now = 8 * 24 * 60 * 60 * 1000;
    assert.equal(await claim("a"), true);
  });

  it("失敗を返せなくても投げない（キューに送り直させない）", async () => {
    const send = (async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;
    const handle = createJobHandler({
      store,
      run: async () => failed,
      history: new MemoryRunHistory(),
      fetch: send,
    });
    assert.equal(await handle({ ...job, replyUrl: "https://hooks.slack.com/x" }), failed);
  });
});

describe("Cloud Tasks", () => {
  const config = {
    queue: "projects/p/locations/l/queues/q",
    workerUrl: "https://worker.example.com/jobs",
    workerToken: TOKEN,
    serviceAccount: "sa@p.iam.gserviceaccount.com",
  };

  it("Worker の /jobs に、合言葉と OIDC トークン付きで届くタスクを作る", async () => {
    const { calls, send } = recorder();
    await cloudTasksQueue(config, send, async () => "access").enqueue(job);
    assert.equal(
      calls[0]?.url,
      "https://cloudtasks.googleapis.com/v2/projects/p/locations/l/queues/q/tasks",
    );
    assert.equal(
      (calls[0]?.init?.headers as Record<string, string> | undefined)?.authorization,
      "Bearer access",
    );
    const { name, httpRequest } = JSON.parse(String(calls[0]?.init?.body)).task;
    assert.equal(name, `${config.queue}/tasks/job-1`);
    assert.equal(httpRequest.url, config.workerUrl);
    assert.equal(httpRequest.headers["x-tasuki-token"], TOKEN);
    assert.deepEqual(httpRequest.oidcToken, {
      serviceAccountEmail: config.serviceAccount,
      audience: "https://worker.example.com",
    });
    assert.deepEqual(JSON.parse(Buffer.from(httpRequest.body, "base64").toString()), job);
  });

  it("積めなければ投げる（受け口が Slack にエラーを返せるように）", async () => {
    const { send } = recorder(() => new Response("denied", { status: 403 }));
    await assert.rejects(cloudTasksQueue(config, send, async () => "a").enqueue(job), /403/);
  });

  it("同じ名前のタスクがあれば重複とみなし、ほかの 409 は積めなかったとみなす", async () => {
    const conflict = (status: string) =>
      recorder(() => Response.json({ error: { code: 409, status } }, { status: 409 })).send;
    const enqueue = (send: typeof fetch) =>
      cloudTasksQueue(config, send, async () => "a").enqueue(job);
    assert.equal(await enqueue(conflict("ALREADY_EXISTS")), "duplicate");
    await assert.rejects(enqueue(conflict("ABORTED")), /409/);
  });

  it("メタデータサーバーのトークンは切れるまで使い回し、同時に来ても 1 回だけ取る", async () => {
    const { calls, send } = recorder(() =>
      Response.json({ access_token: "tok", expires_in: 3600 }),
    );
    const token = metadataAccessToken(send);
    assert.deepEqual(await Promise.all([token(), token()]), ["tok", "tok"]);
    assert.equal(await token(), "tok");
    assert.equal(calls.length, 1);
    assert.equal(
      (calls[0]?.init?.headers as Record<string, string> | undefined)?.["metadata-flavor"],
      "Google",
    );
  });
});

describe("queueConfigFromEnv", () => {
  const env = {
    QUEUE: "cloud-tasks",
    CLOUD_TASKS_QUEUE: "projects/p/locations/l/queues/q",
    WORKER_URL: "https://worker.example.com/jobs",
    WORKER_TOKEN: TOKEN,
  };

  it("既定は同じプロセスのキュー", () => {
    assert.deepEqual(queueConfigFromEnv({}), { kind: "memory" });
  });

  it("cloud-tasks は必要な値がそろわなければ起動を止める", () => {
    assert.equal(queueConfigFromEnv(env).kind, "cloud-tasks");
    assert.throws(() => queueConfigFromEnv({ ...env, QUEUE: "sqs" }), /memory か cloud-tasks/);
    assert.throws(
      () => queueConfigFromEnv({ ...env, CLOUD_TASKS_QUEUE: "q" }),
      /CLOUD_TASKS_QUEUE/,
    );
    assert.throws(() => queueConfigFromEnv({ ...env, WORKER_URL: "http://x" }), /WORKER_URL/);
    assert.throws(() => queueConfigFromEnv({ ...env, WORKER_TOKEN: "short" }), /WORKER_TOKEN/);
  });
});
