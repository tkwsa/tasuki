import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { d1History } from "../apps/cloudflare/src/history-d1.ts";
import type { D1 } from "../apps/cloudflare/src/platform.ts";
import { type InstanceJob, workflowsQueue } from "../apps/cloudflare/src/queue.ts";
import { runJob } from "../apps/cloudflare/src/run-job.ts";
import { savedSize } from "../apps/cloudflare/src/saved-size.ts";
import { staticStore } from "../apps/cloudflare/src/static-store.ts";
import { stepStarts, trimStarts } from "../apps/cloudflare/src/step-starts.ts";
import { type Durable, runWorkflow } from "../packages/core/src/workflow/engine.ts";
import { fakeBinding, fakeD1, fakeInstance } from "./fake-workflows.ts";
import { fakeDeps, fakeLlm, load } from "./helpers.ts";

const SECRET = "secret-value";
const source = (text = "{{ steps.pick.title }}", post = "") => `id: wf
name: wf
trigger: { type: command, command: /wf }
steps:
  - { id: get, type: http, url: "https://api.test/item" }
  - { id: pick, type: set, values: { title: "{{ steps.get.body.title }}" } }
  - { id: pause, type: wait, seconds: 60 }
  - { id: post, type: ${post === "" ? `slack.post, channel: C1, text: "${text}"` : post} }
`;
const job: InstanceJob = {
  id: "job-1",
  workflowId: "wf",
  trigger: {},
  source: "slack",
  replyUrl: "https://hooks.slack.com/x",
  durable: true,
};

type Reply = (url: string) => Response | undefined;

const setup = (t: TestContext, reply: Reply = () => undefined) => {
  const logs: string[] = [];
  for (const level of ["info", "warn", "error"] as const) {
    t.mock.method(console, level, (line: unknown) => logs.push(String(line)));
  }
  const calls: { url: string; body: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    new URL(url);
    calls.push({ url: String(url), body: String(init?.body ?? "") });
    const given = reply(String(url));
    if (given !== undefined) {
      return given;
    }
    return String(url).includes("slack.com")
      ? Response.json({ ok: true, channel: "C1", ts: "1" })
      : Response.json({ title: `item-${calls.length}`, token: SECRET });
  });
  const env = {
    DB: fakeD1(),
    JOBS: fakeBinding,
    BOT_RUNS: { limit: async () => ({ success: true }) },
    SLACK_BOT_TOKEN: "xoxb-1",
  };
  const count = (part: string) => calls.filter(({ url }) => url.includes(part)).length;
  const run = async () => (await d1History(env.DB).list())[0];
  return { env, calls, count, run, logs };
};
const store = staticStore({ wf: source() });

/** 最初の実行の結果だけ、履歴に書けなかったことにする */
const withoutHistory =
  (prepare: D1["prepare"]): D1["prepare"] =>
  (sql) =>
    prepare(sql.replace("INSERT OR REPLACE INTO runs", "INSERT OR IGNORE INTO lost"));

describe("途中から再開できるステップ（Cloudflare）", () => {
  it("どこで落ちても、済んだステップは動かし直さず、残した結果で続ける", async (t) => {
    const cases: NonNullable<Parameters<typeof fakeInstance>[0]>[] = [
      {},
      { plan: "during" },
      { "step:get": "before" },
      { "step:get": "after" },
      { "wait:pause": "during" },
      { "step:post": "before" },
      { "step:post": "after", record: "during", reply: "before" },
    ];
    for (const crashes of cases) {
      const { env, count, run, calls } = setup(t);
      const instance = fakeInstance(crashes);
      await instance.run((step) => runJob(env, store, job, step));
      const label = JSON.stringify(crashes);
      assert.equal((await run())?.status, "succeeded", label);
      assert.deepEqual([count("api.test"), count("chat.postMessage")], [1, 1], label);
      assert.match(calls[1]?.body ?? "", /item-1/, label);
      assert.equal(instance.restarts(), Object.keys(crashes).length, label);
      t.mock.restoreAll();
    }
  });

  it("送ったあと結果を残す前に落ちたら、送り直さず、不明として残す", async (t) => {
    const { env, count, run, logs } = setup(t);
    const instance = fakeInstance({ "step:post": "during" });
    await instance.run((step) => runJob(env, store, job, step));
    assert.equal(count("chat.postMessage"), 1);
    const result = await run();
    assert.deepEqual([result?.status, result?.cause], ["failed", "unknown-outcome"]);
    const post = result?.steps.at(-1);
    assert.deepEqual([post?.id, post?.unknown], ["post", true]);
    assert.match(post?.error ?? "", /済んだか分からない/);
    assert.equal(count("hooks.slack.com"), 1);
    assert.ok(logs.some((line) => /run\.finished.*unknown-outcome/.test(line)));
  });

  it("相手が断った失敗と、届いたか分からない失敗を分ける", async (t) => {
    const outcome = async (reply: Reply, definition = source()) => {
      const { env, run, count } = setup(t, reply);
      const target = staticStore({ wf: definition });
      await fakeInstance().run((step) => runJob(env, target, job, step));
      const result = await run();
      assert.equal(count("chat.postMessage") + count("write.test"), 1);
      t.mock.restoreAll();
      return [result?.status, result?.cause];
    };
    const lost = (part: string) => (url: string) => {
      if (url.includes(part)) {
        throw new Error("reset");
      }
      return undefined;
    };
    const slack = "chat.postMessage";
    const refused: Reply = (url) =>
      url.includes(slack) ? Response.json({ ok: false, error: "not_in_channel" }) : undefined;
    const broken: Reply = (url) =>
      url.includes(slack) ? new Response("<html>", { status: 502 }) : undefined;
    assert.deepEqual(await outcome(refused), ["failed", undefined]);
    assert.deepEqual(await outcome(lost(slack)), ["failed", "unknown-outcome"]);
    assert.deepEqual(await outcome(broken), ["failed", "unknown-outcome"]);
    const write = source("", 'http, method: POST, url: "https://write.test/"');
    assert.deepEqual(await outcome(lost("write.test"), write), ["failed", "unknown-outcome"]);
    const denied: Reply = (url) =>
      url.includes("write.test") ? new Response("no", { status: 400 }) : undefined;
    assert.deepEqual(await outcome(denied, write), ["failed", undefined]);
    const gateway: Reply = (url) =>
      url.includes("write.test") ? new Response("no", { status: 504 }) : undefined;
    assert.deepEqual(await outcome(gateway, write), ["failed", "unknown-outcome"]);
    const cut: Reply = (url) => {
      const body = new ReadableStream({ start: (stream) => stream.error(new Error("cut")) });
      return url.includes("write.test") ? new Response(body) : undefined;
    };
    assert.deepEqual(await outcome(cut, write), ["failed", "unknown-outcome"]);
    const inside: Reply = (url) =>
      url.includes(slack) ? Response.json({ ok: false, error: "fatal_error" }) : undefined;
    assert.deepEqual(await outcome(inside), ["failed", "unknown-outcome"]);
  });

  it("送る前の間違いは、不明にしない", async (t) => {
    for (const definition of [
      source("", 'http, method: POST, url: "{{ steps.get.body.none }}"'),
      source("{{ steps.pick.title | nope }}"),
    ]) {
      const { env, run, calls } = setup(t);
      const target = staticStore({ wf: definition });
      await fakeInstance().run((step) => runJob(env, target, job, step));
      const result = await run();
      assert.deepEqual([result?.status, result?.cause], ["failed", undefined]);
      assert.equal(calls.filter(({ url }) => !url.startsWith("https://hooks")).length <= 2, true);
      t.mock.restoreAll();
    }
  });

  it("待っている間に落ちたら、残りの時間だけ待つ", async (t) => {
    const { env } = setup(t);
    const instance = fakeInstance({ "wait:pause": "during" });
    await instance.run(async (step) => {
      if (instance.restarts() === 1) {
        instance.clock.now += 45_000;
      }
      await runJob(env, store, job, step);
    });
    assert.deepEqual(instance.sleeps, [15_000]);
  });

  it("待っている間に別の版や設定になっても、始めたときの定義と動かし方で続ける", async (t) => {
    const { env, calls, run } = setup(t);
    const started = await store.workflow("wf");
    const target = { ...job, version: started?.version ?? "" };
    const instance = fakeInstance({ "wait:pause": "during" });
    const changed = [staticStore({ wf: source("changed") }), staticStore({})];
    for (const next of changed) {
      await instance.run((step) => runJob(env, instance.restarts() ? next : store, target, step));
    }
    assert.match(calls[1]?.body ?? "", /item-1/);
    assert.equal((await run())?.workflowVersion, started?.version);
    // 動かし方は、積むときに決めて instance に持たせる
    const params: object[] = [];
    const binding = {
      ...fakeBinding,
      create: async (made: { params: object }) => params.push(made.params),
    };
    const { durable: _durable, ...plain } = job;
    await workflowsQueue(binding, async () => true).enqueue(plain);
    await workflowsQueue(binding, async () => false).enqueue(plain);
    assert.deepEqual(params, [job, plain]);
  });

  it("保存が空の instance で同じ Job が届いても、方式や定義が変わっていても、動かし直さない", async (t) => {
    const { durable: _durable, ...plain } = job;
    const onError = "onError:\n  - { id: e, type: template, text: x }\n";
    const changed = staticStore({ wf: source().replace("id: post", "id: other") });
    const single = staticStore({ wf: source() + onError });
    const quick = staticStore({ wf: source().replace(/ {2}- \{ id: pause.*\n/, "") });
    for (const [first, firstJob, second, secondJob] of [
      [store, job, store, job],
      [quick, plain, store, job],
      [store, job, quick, plain],
      [store, job, single, job],
      [store, job, changed, job],
      [store, job, changed, { ...job, version: "a".repeat(40) }],
    ] as const) {
      const { env, count, run, logs } = setup(t);
      await fakeInstance().run((step) => runJob(env, first, firstJob, step));
      const again = fakeInstance().run((step) => runJob(env, second, secondJob, step));
      await assert.rejects(again, /前に動かし始めている/);
      assert.deepEqual([count("api.test"), count("chat.postMessage")], [1, 1]);
      assert.equal((await run())?.status, "succeeded");
      assert.ok(logs.some((line) => line.includes("run.interrupted")));
      t.mock.restoreAll();
    }
  });

  it("印を残せないときと、結果が大きすぎるときは、不明ではなく失敗にする", async (t) => {
    const down = setup(t);
    const { prepare } = down.env.DB;
    let marks = 0;
    // 実行の印は 1 回失敗してもやり直して付き、ステップの印はずっと付かない
    down.env.DB.prepare = (sql) => {
      if (sql.startsWith("INSERT OR IGNORE INTO step_starts")) {
        marks += 1;
        if (marks !== 2) {
          throw new Error("D1 down");
        }
      }
      return prepare(sql);
    };
    await fakeInstance().run((step) => runJob(down.env, store, job, step));
    const failed = await down.run();
    assert.deepEqual([failed?.cause, down.count("api.test")], [undefined, 0]);
    assert.match(failed?.error?.message ?? "", /動かさなかった: D1 down/);
    t.mock.restoreAll();
    const big = setup(t, (url) =>
      url.includes("api.test") ? Response.json({ title: "x".repeat(1_100_000) }) : undefined,
    );
    await fakeInstance().run((step) => runJob(big.env, store, job, step));
    const large = await big.run();
    assert.deepEqual([large?.cause, big.count("chat.postMessage")], [undefined, 0]);
    assert.match(large?.error?.message ?? "", /結果が大きすぎて残せない/);
  });

  it("後続へは生の値を渡し、履歴では伏せ字にする", async (t) => {
    process.env.WF_TOKEN = SECRET;
    t.after(() => {
      delete process.env.WF_TOKEN;
    });
    const { env, calls, run } = setup(t);
    const target = staticStore({ wf: source("{{ steps.get.body.token }}") });
    const instance = fakeInstance({ "step:get": "after" });
    await instance.run((step) => runJob(env, target, job, step));
    assert.match(calls[1]?.body ?? "", new RegExp(SECRET));
    assert.ok(!JSON.stringify(await run()).includes(SECRET));
    // 再開に要るので、Workflows の保存には生の値が入る
    assert.match(instance.saved.get("step:get") ?? "", new RegExp(SECRET));
  });

  it("1 つの step で動かすときも、途中で落ちたら動かし直さず、途中で切れたと残す", async (t) => {
    const { env, count, run } = setup(t);
    const { durable: _durable, ...plain } = job;
    const target = staticStore({ wf: source().replace(/ {2}- \{ id: pause.*\n/, "") });
    const instance = fakeInstance({ run: "during" });
    // 途中で切れたことを残す前に落ちたことにする
    env.DB.prepare = withoutHistory(env.DB.prepare);
    await assert.rejects(
      instance.run((step) => runJob(env, target, plain, step)),
      /前に動かし始めている/,
    );
    assert.deepEqual([count("api.test"), count("chat.postMessage")], [1, 1]);
    assert.equal((await run())?.cause, "interrupted");
  });

  it("1 つの step で動かすときも、印を残せなければ動かさず、そう残す", async (t) => {
    const { env, count, run } = setup(t);
    const { prepare } = env.DB;
    env.DB.prepare = (sql) => {
      if (sql.includes("INTO step_starts")) {
        throw new Error("D1 down");
      }
      return prepare(sql);
    };
    const { durable: _durable, ...plain } = job;
    await assert.rejects(fakeInstance().run((step) => runJob(env, store, plain, step)));
    assert.equal(count("api.test"), 0);
    assert.match((await run())?.error?.message ?? "", /^始める印を残せなかったので/);
  });

  it("古い印だけを消す", async () => {
    const db = fakeD1();
    await stepStarts(db, "old").mark("run", "a");
    await db.prepare("UPDATE step_starts SET started_at = 0").all();
    await stepStarts(db, "new").mark("run", "a");
    await trimStarts(db);
    assert.equal((await stepStarts(db, "old").mark("run", "b")).first, true);
    assert.equal((await stepStarts(db, "new").mark("run", "b")).first, false);
  });

  it("残す大きさを、エスケープと 2 バイト文字の分まで見積もる", () => {
    assert.equal(savedSize("abc"), 5);
    assert.equal(savedSize('"""'), 8);
    assert.equal(savedSize(`あ${"a".repeat(99)}`), 200);
  });

  it("まだ扱えない形と、選んでいない Job は、今までどおり 1 つの step で動かす", async (t) => {
    const { env, run } = setup(t);
    const steps = "\nonError:\n  - { id: e, type: template, text: x }\n";
    const withOnError = staticStore({ wf: source() + steps.slice(1) });
    // wait を実際に待たないよう、待つ前に失敗させる
    t.mock.method(globalThis, "fetch", async () => new Response("no", { status: 500 }));
    for (const [target, given, names] of [
      [withOnError, job, ["plan", "run"]],
      [store, { ...job, id: "job-2", durable: undefined }, ["run"]],
      [store, { ...job, id: "job-3", version: "a".repeat(40) }, ["plan", "run"]],
    ] as const) {
      const instance = fakeInstance();
      const { durable, ...rest } = given;
      const made: InstanceJob = durable ? { ...rest, durable } : rest;
      await instance.run((step) => runJob(env, target, made, step));
      assert.deepEqual([...instance.saved.keys()], names);
    }
    assert.equal((await run())?.cause, "version-mismatch");
  });
});

describe("途中から再開できるステップ（エンジン）", () => {
  it("LLM の結果を残して後続に渡し、呼び直さず、呼んだ回数も引き継ぐ", async () => {
    const saved = new Map<string, unknown>();
    const durable: Durable = {
      once: async <T>(name: string, work: () => Promise<T>) => {
        if (!saved.has(name)) {
          saved.set(name, JSON.parse(JSON.stringify(await work())));
        }
        return saved.get(name) as T;
      },
      sleep: async () => undefined,
    };
    const workflow = load(`  - { id: a, type: llm, model: m, prompt: one }
  - { id: b, type: llm, model: m, prompt: "{{ steps.a.text }}!" }
  - { id: s, type: slack.post, channel: C1, text: "{{ steps.b.text }}" }`);
    const llm = fakeLlm();
    const deps = { ...fakeDeps(), llm, durable, llmMaxCallsPerRun: 2 };
    const options = { id: "r", mode: "live", source: "slack" } as const;
    const first = await runWorkflow(workflow, {}, options, deps);
    saved.delete("b");
    const second = await runWorkflow(workflow, {}, options, deps);
    assert.deepEqual([first.status, second.status], ["succeeded", "succeeded"]);
    assert.deepEqual(
      llm.requests.map(({ prompt }) => prompt),
      ["one", "one!", "one!"],
    );
    assert.deepEqual(
      deps.posted.map(({ text }) => text),
      ["one!"],
    );
    saved.delete("b");
    const limited = await runWorkflow(workflow, {}, options, { ...deps, llmMaxCallsPerRun: 1 });
    assert.match(limited.error?.message ?? "", /1 回まで/);
  });
});
