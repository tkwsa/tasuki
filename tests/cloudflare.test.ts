import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { d1History } from "../apps/cloudflare/src/history-d1.ts";
import type { D1, D1Statement } from "../apps/cloudflare/src/platform.ts";
import { runJob } from "../apps/cloudflare/src/run-job.ts";
import { dueJobs } from "../apps/cloudflare/src/schedule.ts";
import { staticStore } from "../apps/cloudflare/src/static-store.ts";
import { createDispatch } from "../apps/gateway/src/slack/dispatch.ts";
import { createSlackHttpApp } from "../apps/gateway/src/slack/http.ts";
import type { Job } from "../packages/core/src/jobs/job.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { loadWorkflow } from "./helpers.ts";

const SECRET = "secret";
const yaml = (id: string, trigger: string) =>
  `id: ${id}\nname: ${id}\ntrigger: ${trigger}\nsteps:\n  - id: s\n    type: template\n    text: x\n`;

const setup = (allow = true) => {
  const jobs: Job[] = [];
  const store = staticStore({
    cmd: yaml("cmd", "{ type: command, command: /hello }"),
    msg: yaml("msg", '{ type: message, pattern: "^hi", bots: true }'),
    ask: yaml("ask", "{ type: mention }"),
  });
  const queue = { enqueue: async (job: Job) => void jobs.push(job) };
  const app = createSlackHttpApp({
    signingSecret: SECRET,
    dispatch: createDispatch(store, queue, async () => allow),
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
  const event = (value: object, headers = {}) =>
    post(
      JSON.stringify({
        type: "event_callback",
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
      }).toString();
    const ok = await post(body("/hello"), { headers: form });
    assert.deepEqual([ok.status, await ok.text()], [200, ""]);
    assert.deepEqual(jobs, [
      {
        workflowId: "cmd",
        source: "slack",
        trigger: { user: "U1", channel: "C1", command: "/hello", text: "a b" },
        replyUrl: "https://hooks.slack.com/r",
      },
    ]);
    const missing = await post(body("/none"), { headers: form });
    assert.match(await missing.text(), /対応するワークフローが無い/);
  });

  it("メッセージとメンションを積み、自分の投稿・編集・遅れによる送り直しは捨てる", async () => {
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
    await event(
      { type: "message", user: "U1", text: "hi" },
      { "x-slack-retry-num": "1", "x-slack-retry-reason": "http_timeout" },
    );
    assert.equal(jobs.length, 3);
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
});

describe("Cloudflare の定期実行", () => {
  it("時刻が来たものだけを、タイムゾーンどおりに動かす", () => {
    const daily = loadWorkflow(
      yaml("daily", '{ type: schedule, cron: "0 9 * * 1-5", timezone: Asia/Tokyo, channel: C1 }'),
    );
    const due = (at: string) =>
      dueJobs([daily], Date.parse(at)).map(({ id, params }) => ({ id, trigger: params.trigger }));
    // 月曜の 9:00（日本時間）。起動が数秒ずれても同じ分として扱う
    assert.deepEqual(due("2026-12-28T00:00:07Z"), [
      {
        id: `cron-${Date.parse("2026-12-28T00:00:00Z") / 60_000}-daily`,
        trigger: { channel: "C1", firedAt: "2026-12-28T00:00:00.000Z" },
      },
    ]);
    assert.deepEqual(due("2026-12-28T00:01:00Z"), []);
    assert.deepEqual(due("2026-12-27T00:00:00Z"), []);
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
  const job: Job = { workflowId: "cmd", trigger: {}, source: "slack" };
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
      runs.map(({ status }) => status),
      ["succeeded"],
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
    assert.match(run?.error?.message ?? "", /timed out/);
  });
});
