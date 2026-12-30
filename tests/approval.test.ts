import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it, type TestContext } from "node:test";
import { jobInbox } from "../apps/cloudflare/src/approvals.ts";
import { d1History } from "../apps/cloudflare/src/history-d1.ts";
import type { InstanceJob } from "../apps/cloudflare/src/queue.ts";
import { runJob } from "../apps/cloudflare/src/run-job.ts";
import { staticStore } from "../apps/cloudflare/src/static-store.ts";
import { approvalClick } from "../apps/gateway/src/slack/approval-click.ts";
import { registerHandlers } from "../apps/gateway/src/slack/handlers.ts";
import { createSlackHttpApp } from "../apps/gateway/src/slack/http.ts";
import { warnApprovals } from "../apps/standalone/src/warn-approvals.ts";
import {
  APPROVAL_ACTION,
  parseApprovalClick,
} from "../packages/core/src/workflow/approval-message.ts";
import {
  runWorkflow,
  type SlackMessage,
  type SlackUpdate,
} from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { memoryApprovals } from "../packages/core/src/workflow/memory-approvals.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { parseWorkflow } from "../packages/core/src/workflow/schema.ts";
import { fakeBinding, fakeD1, fakeInstance } from "./fake-workflows.ts";
import { fakeDeps, loadWorkflow } from "./helpers.ts";

const source = (more = "", rest = "") => `id: wf
name: wf
trigger: { type: command, command: /wf }
steps:
  - { id: ask, type: approval, channel: C1, text: "deploy {{ trigger.text }}?"${more} }
  - { id: done, type: slack.post, channel: C1, text: "by {{ steps.ask.user }}" }
${rest}`;
const options = { id: "run-1", mode: "live", source: "slack" } as const;

type Button = { action_id: string; value: string };
const buttons = (message: SlackMessage | undefined): Button[] =>
  (message?.blocks?.[1] as { elements?: Button[] } | undefined)?.elements ?? [];
/** Slack が送ってくる、ボタンが押された知らせ */
const clicked = (button: Button | undefined, user = "U1") => ({
  type: "block_actions",
  user: { id: user },
  response_url: "https://hooks.slack.com/actions/1",
  actions: [button],
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

const setup = (text = source()) => {
  const deps = fakeDeps();
  const updates: SlackUpdate[] = [];
  const slack = {
    postMessage: async (message: SlackMessage) => {
      deps.posted.push(message);
      return { channel: message.channel, ts: "1.0" };
    },
    updateMessage: async (update: SlackUpdate) => void updates.push(update),
  };
  const approvals = memoryApprovals();
  const run = runWorkflow(loadWorkflow(text), { text: "v1" }, options, {
    ...deps,
    slack,
    approvals,
  });
  const replies: string[] = [];
  const click = approvalClick(approvals, async (_url, init) => {
    replies.push(String(init?.body));
    return new Response();
  });
  return { run, posted: deps.posted, updates, click, replies };
};

describe("approval を使えないとき", () => {
  it("投稿できなければ、投稿先を残してふつうの失敗にする", async () => {
    const slack = {
      postMessage: async () => {
        throw new Error("An API error occurred: channel_not_found");
      },
    };
    const deps = { ...fakeDeps(), slack, approvals: memoryApprovals() };
    const run = await runWorkflow(loadWorkflow(source()), {}, options, deps);
    assert.deepEqual(
      [run.status, run.cause, run.steps[0]?.unknown],
      ["failed", undefined, undefined],
    );
    assert.match(run.steps[0]?.error ?? "", /channel_not_found/);
    assert.match(JSON.stringify(run.steps[0]?.input), /"channel":"C1"/);
  });

  it("使えない構成では、起動のときにワークフローの名前を知らせる", async (t) => {
    const lines: string[] = [];
    t.mock.method(console, "warn", (line: unknown) => lines.push(String(line)));
    const plain = loadWorkflow(source().replace(/ {2}- \{ id: ask.*\n/, ""));
    const store = { workflows: async () => [plain, loadWorkflow(source())] };
    await warnApprovals(store, false);
    assert.equal(lines.length, 0);
    await warnApprovals(store, true);
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /approval\.unavailable.*wf/);
  });
});

describe("approval ステップ", () => {
  it("承認されたら続け、もう一度押しても続きは 1 回だけ", async (t) => {
    t.mock.method(console, "info", () => undefined);
    const { run, posted, updates, click, replies } = setup();
    await tick();
    const [approve, reject] = buttons(posted[0]);
    assert.equal(posted.length, 1);
    await click(clicked(approve));
    await click(clicked(reject, "U2"));
    const result = await run;
    assert.equal(result.status, "succeeded");
    assert.deepEqual(
      posted.map(({ text }) => text),
      ["deploy v1?", "by U1"],
    );
    assert.match(JSON.stringify(updates), /<@U1> が承認した/);
    assert.doesNotMatch(JSON.stringify(updates[0]?.blocks), /button/);
    assert.match(replies.join(), /もう待っていない/);
  });

  it("却下か期限切れなら、残りを飛ばして終える", async (t) => {
    t.mock.method(console, "info", () => undefined);
    const rejected = setup();
    await tick();
    await rejected.click(clicked(buttons(rejected.posted[0])[1]));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const expired = setup(source(", timeoutMinutes: 5"));
    await tick();
    t.mock.timers.tick(5 * 60_000);
    for (const [{ run, posted }, decision] of [
      [rejected, "rejected"],
      [expired, "expired"],
    ] as const) {
      const result = await run;
      assert.deepEqual([result.status, result.stoppedBy, posted.length], ["succeeded", "ask", 1]);
      assert.match(JSON.stringify(result.steps[0]?.output), new RegExp(`"decision":"${decision}"`));
    }
  });

  it("押せる人を絞ると、ほかの人が押しても待ち続け、本人にだけ伝える", async (t) => {
    t.mock.method(console, "info", () => undefined);
    t.mock.method(console, "warn", () => undefined);
    const { run, posted, click, replies } = setup(source(", approvers: [UBOSS]"));
    await tick();
    const [approve] = buttons(posted[0]);
    await click(clicked(approve, "U1"));
    await tick();
    assert.equal(posted.length, 1);
    assert.match(replies.join(), /ephemeral.*押せる人に入っていない/);
    await click(clicked(approve, "UBOSS"));
    assert.equal((await run).status, "succeeded");
    assert.equal(posted[1]?.text, "by UBOSS");
  });

  it("テスト実行では待たずに承認されたことにし、返事を待てない動かし方では失敗にする", async (t) => {
    t.mock.method(console, "info", () => undefined);
    const deps = fakeDeps();
    const run = createRunner(deps, new MemoryRunHistory());
    const tested = await run(loadWorkflow(source()), {}, { mode: "test", source: "ui" });
    assert.deepEqual([tested.status, deps.posted.length], ["succeeded", 0]);
    const live = await runWorkflow(loadWorkflow(source()), {}, options, deps);
    assert.match(live.error?.message ?? "", /approval を使えない/);
    assert.equal(deps.posted.length, 0);
  });

  it("途中から再開できない形と、ほかのワークフローからの呼び出しは断る", async () => {
    const onError = "onError:\n  - { id: e, type: template, text: x }\n";
    const loop = `  - { id: l, type: loop, items: "{{ trigger.x }}", steps: [{ id: s, type: template, text: x }] }\n`;
    for (const rest of [onError, loop, "  - { id: c, type: workflow, workflow: other }\n"]) {
      const parsed = parseWorkflow(source("", rest));
      assert.match(JSON.stringify(parsed), /loop・workflow・onError を書けない/);
    }
    const caller = loadWorkflow(
      "id: c\nname: c\ntrigger: { type: mention }\nsteps:\n  - { id: call, type: workflow, workflow: wf }\n",
    );
    const deps = { ...fakeDeps(), workflows: async () => loadWorkflow(source()) };
    assert.match((await runWorkflow(caller, {}, options, deps)).error?.message ?? "", /呼べない/);
  });
});

describe("ボタンの受け口", () => {
  it("Slack の HTTP は、署名の合うものだけを届け、届けられなければ失敗を返す", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const received: unknown[] = [];
    let broken = false;
    const app = createSlackHttpApp({
      signingSecret: "s",
      dispatch: undefined as never,
      botId: async () => undefined,
      onClick: async (payload) => {
        if (broken) {
          throw new Error("down");
        }
        received.push(payload);
      },
    });
    const post = (secret: string) => {
      const body = new URLSearchParams({ payload: JSON.stringify({ type: "x" }) }).toString();
      const at = String(Math.floor(Date.now() / 1000));
      const digest = createHmac("sha256", secret).update(`v0:${at}:${body}`).digest("hex");
      const headers = {
        "content-type": "application/x-www-form-urlencoded",
        "x-slack-request-timestamp": at,
        "x-slack-signature": `v0=${digest}`,
      };
      return app.request("/slack/events", { method: "POST", headers, body });
    };
    assert.equal((await post("wrong")).status, 401);
    assert.equal((await post("s")).status, 200);
    assert.deepEqual(received, [{ type: "x" }]);
    broken = true;
    assert.equal((await post("s")).status, 500);
  });

  it("Bolt では、届け終えてから ack を返す", async () => {
    const order: string[] = [];
    let listener: (args: object) => Promise<void> = async () => undefined;
    const app = {
      use() {},
      command() {},
      message() {},
      event() {},
      error() {},
      action(pattern: RegExp, given: typeof listener) {
        assert.equal(pattern, APPROVAL_ACTION);
        listener = given;
      },
    };
    registerHandlers(app as never, {} as never, {} as never, async () => void order.push("click"));
    await listener({ body: {}, ack: async () => void order.push("ack") });
    assert.deepEqual(order, ["click", "ack"]);
  });

  it("ほかのボタンは読まない", () => {
    assert.equal(parseApprovalClick(clicked({ action_id: "other", value: "{}" })), null);
    assert.equal(parseApprovalClick({ type: "view_submission" }), null);
  });
});

describe("Cloudflare の承認", () => {
  const job: InstanceJob = {
    id: "job-1",
    workflowId: "wf",
    trigger: { text: "v1" },
    source: "slack",
    durable: true,
  };
  const cloudflare = (t: TestContext) => {
    for (const level of ["info", "warn", "error"] as const) {
      t.mock.method(console, level, () => undefined);
    }
    const calls: { url: string; body: string }[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body) });
      return Response.json({ ok: true, channel: "C1", ts: "1.0" });
    });
    const env = {
      DB: fakeD1(),
      JOBS: fakeBinding,
      BOT_RUNS: { limit: async () => ({ success: true }) },
      SLACK_BOT_TOKEN: "xoxb-1",
    };
    const count = (part: string) => calls.filter(({ url }) => url.includes(part)).length;
    return { env, calls, count, run: async () => (await d1History(env.DB).list())[0] };
  };
  const store = staticStore({ wf: source() });

  it("どこで落ちても、投稿し直さずに続きから待ち、続きは 1 回だけ動く", async (t) => {
    const cases: Parameters<typeof fakeInstance>[0][] = [
      {},
      { "step:ask": "after" },
      { "approval:ask": "before" },
      { "approval:ask": "after" },
      { "step:ask/close": "during" },
      { "step:done": "before" },
    ];
    for (const crashes of cases) {
      const { env, count, run } = cloudflare(t);
      const instance = fakeInstance(crashes);
      const payload = { decision: "approved", user: "U1" };
      // 待ち始める前に押されても、2 回押されても
      instance.events.push({ type: "approval-ask", payload }, { type: "approval-ask", payload });
      await instance.run((step) => runJob(env, store, job, step));
      const label = JSON.stringify(crashes);
      assert.equal((await run())?.status, "succeeded", label);
      assert.deepEqual([count("chat.postMessage"), count("chat.update")], [2, 1], label);
      t.mock.restoreAll();
    }
  });

  it("期限が過ぎたら残りを飛ばし、待つ仕組みの失敗は期限切れにしない", async (t) => {
    const { env, count, run } = cloudflare(t);
    await fakeInstance().run((step) => runJob(env, store, job, step));
    assert.deepEqual([(await run())?.stoppedBy, count("chat.postMessage")], ["ask", 1]);
    const waitForEvent = async () => {
      throw new Error("internal error");
    };
    const other = cloudflare(t);
    await fakeInstance().run((step) => runJob(other.env, store, job, { ...step, waitForEvent }));
    assert.equal((await other.run())?.status, "failed");
  });

  it("押されたら待っている instance に届け、無いか終わっていれば届けない", async () => {
    const sent: object[] = [];
    const inbox = (status: string) =>
      jobInbox({
        ...fakeBinding,
        get: async () => ({
          status: async () => ({ status }),
          sendEvent: async (event) => void sent.push(event),
        }),
      });
    const key = { runId: "job-1", stepId: "ask" };
    const approval = { decision: "approved", user: "U1" } as const;
    assert.equal(await inbox("waiting").submit(key, approval), true);
    assert.equal(await inbox("complete").submit(key, approval), false);
    assert.equal(await jobInbox(fakeBinding).submit(key, approval), false);
    await inbox("waiting").submit({ ...key, stepId: "a".repeat(200) }, approval);
    assert.deepEqual(sent[0], { type: "approval-ask", payload: approval });
    assert.match((sent[1] as { type: string }).type, /^[\w-]{1,100}$/);
  });
});
