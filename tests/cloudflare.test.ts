import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { d1History } from "../apps/cloudflare/src/history-d1.ts";
import type { D1, D1Statement } from "../apps/cloudflare/src/platform.ts";
import { workflowsQueue } from "../apps/cloudflare/src/queue.ts";
import { runJob } from "../apps/cloudflare/src/run-job.ts";
import { dueJobs, enqueueDue } from "../apps/cloudflare/src/schedule.ts";
import { staticStore } from "../apps/cloudflare/src/static-store.ts";
import { type AllowBotRun, memoryBotLimit } from "../apps/gateway/src/slack/bot-throttle.ts";
import { createDispatch } from "../apps/gateway/src/slack/dispatch.ts";
import { createSlackHttpApp } from "../apps/gateway/src/slack/http.ts";
import type { Job } from "../packages/core/src/jobs/job.ts";
import { jobId } from "../packages/core/src/jobs/job-id.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { loadWorkflow } from "./helpers.ts";

const SECRET = "secret";
const yaml = (id: string, trigger: string) =>
  `id: ${id}\nname: ${id}\ntrigger: ${trigger}\nsteps:\n  - id: s\n    type: template\n    text: x\n`;

/** Workflows の binding と同じく、同じ id を断る。failures 回までは積めない */
const fakeJobs = (failures = 0) => {
  const jobs: Job[] = [];
  let left = failures;
  const create = async ({ id, params }: { id?: string; params: object }) => {
    if (left > 0) {
      left -= 1;
      throw new Error("unavailable");
    }
    if (jobs.some((job) => job.id === id)) {
      throw new Error("instance exists (instance.already_exists)");
    }
    jobs.push(params as Job);
  };
  return { jobs, binding: { create } };
};

const setup = (allow: AllowBotRun | boolean = true, failures = 0) => {
  const { jobs, binding } = fakeJobs(failures);
  const store = staticStore({
    cmd: yaml("cmd", "{ type: command, command: /hello }"),
    msg: yaml("msg", '{ type: message, pattern: "^hi", bots: true }'),
    ask: yaml("ask", "{ type: mention }"),
    ask2: yaml("ask2", "{ type: mention, pattern: twice }"),
  });
  const queue = workflowsQueue(binding);
  const app = createSlackHttpApp({
    signingSecret: SECRET,
    dispatch: createDispatch(store, queue, typeof allow === "boolean" ? async () => allow : allow),
    botId: async () => "BSELF",
  });
  const post = (
    body: string,
    { age = 0, secret = SECRET, headers = {} as Record<string, string> } = {},
  ) => {
    const timestamp = String(Math.floor(Date.now() / 1000) - age);
    const digest = createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
    return app.request("/slack/events", {
      method: "POST",
      headers: {
        "x-slack-request-timestamp": timestamp,
        "x-slack-signature": `v0=${digest}`,
        ...headers,
      },
      body,
    });
  };
  let events = 0;
  const event = (value: object, eventId = `Ev${++events}`, headers = {}) =>
    post(
      JSON.stringify({
        type: "event_callback",
        event_id: eventId,
        event: { channel: "C1", ts: "1.0", ...value },
        authorizations: [{ user_id: "USELF" }],
      }),
      { headers },
    );
  return { jobs, post, event };
};

describe("Slack の HTTP の受け口（Bolt なし）", () => {
  const form = { "content-type": "application/x-www-form-urlencoded" };

  it("署名が違うものと古いものは断り、URL の確認には challenge を返す", async () => {
    const { jobs, post } = setup();
    const body = JSON.stringify({ type: "url_verification", challenge: "abc" });
    assert.equal((await post(body, { secret: "wrong" })).status, 401);
    assert.equal((await post(body, { age: 600 })).status, 401);
    assert.deepEqual(await (await post(body)).json(), { challenge: "abc" });
    assert.deepEqual(jobs, []);
  });

  it("コマンドは積んで空で応答し、当たるものが無ければ本人に知らせる", async () => {
    const { jobs, post } = setup();
    const body = (command: string) =>
      new URLSearchParams({
        command,
        text: "a b",
        user_id: "U1",
        channel_id: "C1",
        response_url: "https://hooks.slack.com/r",
        trigger_id: "T1",
      }).toString();
    const ok = await post(body("/hello"), { headers: form });
    assert.deepEqual([ok.status, await ok.text()], [200, ""]);
    assert.deepEqual(jobs, [
      {
        id: await jobId("slack", "T1", "cmd"),
        workflowId: "cmd",
        version: jobs[0]?.version,
        source: "slack",
        trigger: { user: "U1", channel: "C1", command: "/hello", text: "a b" },
        replyUrl: "https://hooks.slack.com/r",
      },
    ]);
    assert.match(jobs[0]?.version ?? "", /^[0-9a-f]{40}$/);
    const missing = await post(body("/none"), { headers: form });
    assert.match(await missing.text(), /対応するワークフローが無い/);
  });

  it("メッセージとメンションを積み、自分の投稿と編集は捨てる", async () => {
    const { jobs, event } = setup();
    await event({ type: "message", user: "U1", text: "hi" });
    await event({ type: "app_mention", user: "U1", text: "<@USELF> do it" });
    await event({ type: "message", bot_id: "BOTHER", text: "hi bot" });
    assert.deepEqual(
      jobs.map((job) => [job.workflowId, job.trigger.text, job.trigger.bot]),
      [
        ["msg", "hi", undefined],
        ["ask", "do it", undefined],
        ["msg", "hi bot", "BOTHER"],
      ],
    );
    await event({ type: "message", bot_id: "BSELF", text: "hi" });
    await event({ type: "message", user: "USELF", text: "hi" });
    await event({ type: "message", subtype: "message_changed", text: "hi" });
    assert.equal(jobs.length, 3);
  });

  it("同じイベントは、送り直しでも同時でも、当たったワークフローごとに 1 回だけ積む", async (t) => {
    t.mock.method(console, "info", () => undefined);
    const { jobs, event } = setup();
    const send = () => event({ type: "app_mention", user: "U1", text: "twice" }, "Ev1");
    const responses = [...(await Promise.all([send(), send()])), await send()];
    assert.deepEqual(
      responses.map(({ status }) => status),
      [200, 200, 200],
    );
    assert.deepEqual(jobs.map(({ workflowId }) => workflowId).sort(), ["ask", "ask2"]);
    await event({ type: "app_mention", user: "U1", text: "twice" }, "Ev2");
    assert.equal(jobs.length, 4);
  });

  it("積めなければ 500 を返し、送り直しでは積めなかった分だけを積む", async (t) => {
    t.mock.method(console, "error", () => undefined);
    t.mock.method(console, "info", () => undefined);
    const { jobs, event } = setup(true, 1);
    const send = () => event({ type: "app_mention", user: "U1", text: "twice" }, "Ev1");
    assert.equal((await send()).status, 500);
    assert.equal(jobs.length, 1);
    assert.equal((await send()).status, 200);
    assert.deepEqual(jobs.map(({ workflowId }) => workflowId).sort(), ["ask", "ask2"]);
  });

  it("回数の上限を超えたら、bot の投稿だけ止める", async () => {
    const { jobs, event } = setup(false);
    await event({ type: "message", bot_id: "BOTHER", text: "hi" });
    await event({ type: "message", user: "U1", text: "hi" });
    assert.deepEqual(
      jobs.map((job) => job.trigger.user),
      ["U1"],
    );
  });

  it("bot の投稿の送り直しは、新しい投稿の枠を使わない", async (t) => {
    t.mock.method(console, "info", () => undefined);
    const { jobs, event } = setup(memoryBotLimit());
    const send = (id: string, headers = {}) =>
      event({ type: "message", bot_id: "BOTHER", text: `hi ${id}` }, id, headers);
    const retry = { "x-slack-retry-num": "1", "x-slack-retry-reason": "http_timeout" };
    for (const id of ["A", "B", "C"]) {
      await send(id);
      await send(id, retry);
    }
    await send("D");
    await send("E");
    assert.deepEqual(
      jobs.map((job) => job.trigger.text),
      ["hi A", "hi B", "hi C", "hi D", "hi E"],
    );
  });

  it("上限いっぱいの投稿を積めなくても、送り直しで積める", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const { jobs, event } = setup(memoryBotLimit(), 1);
    const send = (id: string, headers = {}) =>
      event({ type: "message", bot_id: "BOTHER", text: "hi" }, id, headers);
    assert.equal((await send("A")).status, 500);
    for (const id of ["B", "C", "D", "E"]) {
      await send(id);
    }
    assert.equal((await send("A", { "x-slack-retry-num": "1" })).status, 200);
    assert.equal(jobs.length, 5);
  });
});

describe("Cloudflare の定期実行", () => {
  it("時刻が来たものだけを、タイムゾーンどおりに動かす", async () => {
    const daily = loadWorkflow(
      yaml("daily", '{ type: schedule, cron: "0 9 * * 1-5", timezone: Asia/Tokyo, channel: C1 }'),
    );
    const due = async (at: string) =>
      (await dueJobs([daily], Date.parse(at))).map(({ id, trigger }) => ({ id, trigger }));
    // 月曜の 9:00（日本時間）。起動が数秒ずれても同じ分として扱う
    assert.deepEqual(await due("2026-12-28T00:00:07Z"), [
      {
        id: await jobId("schedule", "2026-12-28T00:00:00.000Z", "daily"),
        trigger: { channel: "C1", firedAt: "2026-12-28T00:00:00.000Z" },
      },
    ]);
    assert.deepEqual(await due("2026-12-28T00:01:00Z"), []);
    assert.deepEqual(await due("2026-12-27T00:00:00Z"), []);
  });

  it("同じ分が 2 回届いても 1 回だけ積み、積めなければやり直す", async () => {
    const { jobs, binding } = fakeJobs(1);
    const every = loadWorkflow(yaml("every", '{ type: schedule, cron: "* * * * *", channel: C1 }'));
    const due = await dueJobs([every], Date.parse("2026-12-28T00:00:07Z"));
    await enqueueDue(workflowsQueue(binding), due);
    await enqueueDue(workflowsQueue(binding), due);
    assert.equal(jobs.length, 1);
  });
});

/** D1 と同じ口を node:sqlite で用意する */
const fakeD1 = (): D1 => {
  const db = new DatabaseSync(":memory:");
  const statement = (sql: string, values: (string | number)[]): D1Statement => ({
    bind: (...bound) => statement(sql, bound),
    all: async () => ({
      results: db.prepare(sql).all(...values) as unknown as { result: string }[],
    }),
  });
  return {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => Promise.all(statements.map((item) => item.all())),
  };
};

describe("D1 の実行履歴", () => {
  const run = (id: string, workflowId: string, output = "x"): RunResult => ({
    id,
    workflowId,
    workflowName: workflowId,
    mode: "live",
    source: "slack",
    status: "succeeded",
    startedAt: "",
    finishedAt: "",
    trigger: {},
    steps: [{ id: "s", type: "template", status: "succeeded", output, durationMs: 1 }],
  });

  it("新しい順に返し、ワークフローで絞れて、id で引ける", async () => {
    const history = d1History(fakeD1());
    await history.add(run("1", "a"));
    await history.add(run("2", "b"));
    assert.deepEqual(
      (await history.list()).map(({ id }) => id),
      ["2", "1"],
    );
    assert.deepEqual(
      (await history.list("a")).map(({ id }) => id),
      ["1"],
    );
    assert.equal((await history.get("2"))?.workflowId, "b");
    assert.equal(await history.get("none"), undefined);
  });

  it("1 行に収まらない実行は、出力を落として成否を残す", async (t) => {
    t.mock.method(console, "warn", () => undefined);
    const history = d1History(fakeD1());
    await history.add(run("big", "a", "あ".repeat(700_000)));
    const saved = await history.get("big");
    assert.equal(saved?.status, "succeeded");
    assert.equal(saved?.steps[0]?.output, undefined);
  });
});

describe("Workflows で動かす Job", () => {
  const store = staticStore({ cmd: yaml("cmd", "{ type: command, command: /hello }") });
  const job: Job = { id: "job-1", workflowId: "cmd", trigger: {}, source: "slack" };
  const setupEnv = () => ({
    DB: fakeD1(),
    JOBS: { create: async () => undefined },
    BOT_RUNS: { limit: async () => ({ success: true }) },
  });

  it("動かした結果を履歴に 1 件残す", async () => {
    const env = setupEnv();
    await runJob(env, store, job, { do: (_name, _config, callback) => callback() });
    const runs = await d1History(env.DB).list();
    assert.deepEqual(
      runs.map(({ id, status }) => [id, status]),
      [["job-1", "succeeded"]],
    );
  });

  it("途中で切れたら、失敗を履歴に残してから失敗にする", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const env = setupEnv();
    const step = {
      do: async (name: string, _config: object, callback: () => Promise<string>) => {
        if (name === "run") {
          throw new Error("timed out");
        }
        return callback();
      },
    };
    await assert.rejects(runJob(env, store, job, step), /timed out/);
    const [run] = await d1History(env.DB).list();
    assert.equal(run?.status, "failed");
    assert.deepEqual([run?.id, run?.cause], ["job-1", "interrupted"]);
    assert.match(run?.error?.message ?? "", /timed out/);
  });

  it("途中で切れた実行には、積んだときではなく動かした版を残す", async (t) => {
    for (const level of ["error", "warn", "info"] as const) {
      t.mock.method(console, level, () => undefined);
    }
    t.after(() => {
      delete process.env.RUN_OTHER_VERSION;
    });
    const interrupted = async (reaches: boolean) => {
      const env = setupEnv();
      const step = {
        do: async (name: string, _config: object, callback: () => Promise<string>) => {
          if (name !== "run") {
            return callback();
          }
          if (reaches) {
            await callback();
            // 履歴に残す前に切れたことにする
            await env.DB.prepare("DELETE FROM runs").all();
          }
          throw new Error("lost");
        },
      };
      await assert.rejects(runJob(env, store, { ...job, version: "a".repeat(40) }, step), /lost/);
      return (await d1History(env.DB).list())[0]?.workflowVersion;
    };
    process.env.RUN_OTHER_VERSION = "true";
    assert.equal(await interrupted(true), (await store.workflow("cmd"))?.version);
    assert.equal(await interrupted(false), undefined);
    delete process.env.RUN_OTHER_VERSION;
    assert.equal(await interrupted(false), "a".repeat(40));
  });

  it("結果を残し終えてから切れたら、残っている結果を失敗で書き換えない", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const env = setupEnv();
    const step = {
      do: async (name: string, _config: object, callback: () => Promise<string>) => {
        const result = await callback();
        if (name === "run") {
          throw new Error("lost");
        }
        return result;
      },
    };
    await assert.rejects(runJob(env, store, job, step), /lost/);
    const runs = await d1History(env.DB).list();
    assert.deepEqual(
      runs.map(({ status }) => status),
      ["succeeded"],
    );
  });

  it("環境変数を書き間違えていたら、動かせなかったことを履歴に残す", async (t) => {
    t.mock.method(console, "error", () => undefined);
    process.env.HTTP_ALLOWED_HOSTS = "https://a.test/path";
    t.after(() => {
      delete process.env.HTTP_ALLOWED_HOSTS;
    });
    const env = setupEnv();
    const step = {
      do: async (_name: string, _config: object, callback: () => Promise<string>) => callback(),
    };
    await assert.rejects(runJob(env, store, job, step), /許可する宛先/);
    const [run] = await d1History(env.DB).list();
    assert.match(run?.error?.message ?? "", /許可する宛先を読めない/);
  });

  it("ワークフローの失敗と、定義が無いことを、step の戻り値で見分けられる", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const failing = staticStore({
      cmd: "id: cmd\nname: cmd\ntrigger: { type: command, command: /hello }\nsteps:\n  - id: s\n    type: fail\n    message: no\n",
    });
    const returned = async (target: Job) => {
      const results: string[] = [];
      await runJob(setupEnv(), failing, target, {
        do: async (_name, _config, callback) => {
          results.push(await callback());
          return results[0] ?? "";
        },
      });
      return results;
    };
    assert.deepEqual(await returned(job), ["failed"]);
    assert.deepEqual(await returned({ ...job, workflowId: "gone" }), ["missing-definition"]);
  });
});
