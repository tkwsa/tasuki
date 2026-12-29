import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { registerHandlers } from "../apps/gateway/src/slack/handlers.ts";
import { createWebhookApp } from "../apps/gateway/src/webhook/app.ts";
import { createWorkerApp } from "../apps/worker/src/app.ts";
import type { Job } from "../packages/core/src/jobs/job.ts";
import { jobId } from "../packages/core/src/jobs/job-id.ts";
import { parseWorkflow } from "../packages/core/src/workflow/schema.ts";
import { sampleInput } from "../packages/core/src/workflow/trigger-input.ts";
import { loadWorkflow } from "./helpers.ts";

const TOKEN = "t".repeat(32);
const job: Job = { id: "job-1", workflowId: "wf", trigger: {}, source: "schedule" };

const hook = loadWorkflow(`id: hook
name: hook
trigger:
  type: webhook
  provider: github
  events: [push, issues.opened]
  secretEnv: WEBHOOK_SECRET_GITHUB
steps:
  - id: s
    type: template
    text: x
`);

describe("Worker の /jobs", () => {
  it("合言葉が合わなければ 401、形が違えば 400（どちらもログに残す）、合えば動かし終えてから 200", async (t) => {
    const errors = t.mock.method(console, "error", () => undefined);
    const handled: Job[] = [];
    const app = createWorkerApp(async (received) => {
      handled.push(received);
    }, TOKEN);
    const post = (body: unknown, token = TOKEN) =>
      app.request("/jobs", {
        method: "POST",
        headers: { "content-type": "application/json", "x-tasuki-token": token },
        body: JSON.stringify(body),
      });
    assert.equal((await post(job, "x".repeat(32))).status, 401);
    assert.equal((await post({ nope: true })).status, 400);
    assert.equal(errors.mock.callCount(), 2);
    assert.equal((await post(job)).status, 200);
    assert.deepEqual(handled, [job]);
  });

  it("id の無い Job は、Cloud Scheduler の同じ予定なら同じ id、見分けられなければ毎回別の id にする", async () => {
    const ids: string[] = [];
    const app = createWorkerApp(async (received) => void ids.push(received.id), TOKEN);
    const post = (headers: Record<string, string>) =>
      app.request("/jobs", {
        method: "POST",
        headers: { "x-tasuki-token": TOKEN, ...headers },
        body: JSON.stringify({ workflowId: "wf", trigger: {}, source: "schedule" }),
      });
    const scheduled = (name: string, time: string) =>
      post({ "x-cloudscheduler-jobname": name, "x-cloudscheduler-scheduletime": time });
    await scheduled("a", "2026-12-30T00:00:00Z");
    await scheduled("a", "2026-12-30T00:00:00Z");
    await scheduled("a", "2026-12-31T00:00:00Z");
    await scheduled("b", "2026-12-30T00:00:00Z");
    assert.equal(ids[0], ids[1]);
    assert.equal(new Set(ids).size, 3);
    await post({});
    await post({});
    assert.equal(new Set(ids).size, 5);
  });
});

describe("Webhook（GitHub）", () => {
  const secret = "s3cret";
  const setup = (env: Record<string, string> = { WEBHOOK_SECRET_GITHUB: secret }) => {
    const queued: Job[] = [];
    const app = createWebhookApp({
      store: { workflow: async (id) => (id === "hook" ? hook : null) },
      queue: {
        enqueue: async (received) => {
          queued.push(received);
          return "queued";
        },
      },
      env,
    });
    const deliver = (event: string, payload: unknown, signWith = secret, id = "hook") => {
      const body = JSON.stringify(payload);
      const signature = `sha256=${createHmac("sha256", signWith).update(body).digest("hex")}`;
      return app.request(`/webhooks/${id}`, {
        method: "POST",
        headers: {
          "x-github-event": event,
          "x-github-delivery": "d1",
          "x-hub-signature-256": signature,
        },
        body,
      });
    };
    return { queued, deliver };
  };

  it("署名が合い、受けるイベントなら共通の形にして積む", async () => {
    const { queued, deliver } = setup();
    assert.equal((await deliver("issues", { action: "opened", n: 1 })).status, 202);
    assert.deepEqual(queued, [
      {
        id: await jobId("webhook", "d1", "hook"),
        workflowId: "hook",
        source: "webhook",
        trigger: {
          provider: "github",
          event: "issues",
          action: "opened",
          delivery: "d1",
          payload: { action: "opened", n: 1 },
        },
      },
    ]);
  });

  it("受けないイベントと ping は積まずに 2xx、署名違い・鍵なし・無い id は動かさない", async () => {
    const { queued, deliver } = setup();
    assert.equal((await deliver("issues", { action: "closed" })).status, 202);
    assert.equal((await deliver("ping", {})).status, 202);
    assert.equal((await deliver("push", {}, "wrong")).status, 401);
    assert.equal((await deliver("push", {}, secret, "other")).status, 404);
    assert.equal((await setup({}).deliver("push", {})).status, 503);
    assert.deepEqual(queued, []);
  });

  it("鍵は WEBHOOK_SECRET_ か WF_ で始まる環境変数の名前にし、テスト実行は最初のイベントの形で試す", () => {
    assert.equal(parseWorkflow(hookYaml("SECRET")).ok, false);
    assert.deepEqual(sampleInput(hook.trigger), {
      provider: "github",
      event: "push",
      action: null,
      delivery: "sample",
      payload: {},
    });
  });
});

const hookYaml = (secretEnv: string) =>
  `id: x\nname: x\ntrigger:\n  type: webhook\n  provider: github\n  secretEnv: ${secretEnv}\nsteps:\n  - id: s\n    type: template\n    text: x\n`;

describe("Slack の受け口", () => {
  type Listener = (args: Record<string, unknown>) => Promise<void>;
  const command = loadWorkflow(`id: cmd
name: cmd
trigger:
  type: command
  command: /hello
steps:
  - id: s
    type: template
    text: x
`);

  it("コマンドは積み終えてから ack し、失敗の返し先に response_url を渡す", async () => {
    const listeners: Record<string, Listener> = {};
    const fakeApp = {
      use() {},
      command(_pattern: unknown, listener: Listener) {
        listeners.command = listener;
      },
      message() {},
      event() {},
      error() {},
    };
    const order: string[] = [];
    const store = { workflows: async () => [command] };
    registerHandlers(fakeApp as never, store as never, {
      enqueue: async (received) => {
        order.push(`enqueue ${received.workflowId} ${received.replyUrl}`);
        return "queued";
      },
    });
    const ack = async (reply?: { text: string }) => void order.push(`ack ${reply?.text ?? ""}`);
    const base = {
      user_id: "U1",
      channel_id: "C1",
      text: "",
      response_url: "https://hooks.slack.com/r",
    };
    await listeners.command?.({ command: { ...base, command: "/hello" }, ack });
    await listeners.command?.({ command: { ...base, command: "/nope" }, ack });
    assert.deepEqual(order, [
      "enqueue cmd https://hooks.slack.com/r",
      "ack ",
      "ack /nope に対応するワークフローが無い",
    ]);
  });

  it("積めなかったものがあっても ack は返し、本人に動かせなかった数を伝える", async () => {
    const listeners: Record<string, Listener> = {};
    const fakeApp = {
      use() {},
      command(_pattern: unknown, listener: Listener) {
        listeners.command = listener;
      },
      message() {},
      event() {},
      error() {},
    };
    registerHandlers(fakeApp as never, { workflows: async () => [command, command] } as never, {
      enqueue: async () => {
        throw new Error("queue down");
      },
    });
    const acks: unknown[] = [];
    await listeners.command?.({
      command: { user_id: "U1", channel_id: "C1", text: "", command: "/hello", response_url: "" },
      ack: async (reply?: unknown) => void acks.push(reply),
    });
    assert.deepEqual(acks, [
      { response_type: "ephemeral", text: "2 件のワークフローを動かせなかった" },
    ]);
  });

  it("イベントは event_id で Job の id を決め、積めなければ投げ直して Bolt に失敗を返させる", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const mention = loadWorkflow(
      "id: ask\nname: ask\ntrigger: { type: mention }\nsteps:\n  - id: s\n    type: template\n    text: x\n",
    );
    const message = loadWorkflow(
      'id: msg\nname: msg\ntrigger: { type: message, pattern: "." }\nsteps:\n  - id: s\n    type: template\n    text: x\n',
    );
    const listeners: Record<string, Listener> = {};
    let onError: (error: Error) => Promise<void> = async () => {};
    const fakeApp = {
      command() {},
      message(listener: Listener) {
        listeners.message = listener;
      },
      event(name: string, listener: Listener) {
        listeners[name] = listener;
      },
      error(handler: typeof onError) {
        onError = handler;
      },
    };
    const ids: string[] = [];
    let down = false;
    registerHandlers(fakeApp as never, { workflows: async () => [mention, message] } as never, {
      enqueue: async (received) => {
        if (down) {
          throw new Error("queue down");
        }
        ids.push(received.id);
        return "queued";
      },
    });
    const post = { user: "U1", channel: "C1", ts: "1.0", text: "hi" };
    const args = { message: post, event: post, context: {}, body: { event_id: "Ev1" } };
    await listeners.message?.(args);
    await listeners.app_mention?.(args);
    assert.deepEqual(ids, [await jobId("slack", "Ev1", "msg"), await jobId("slack", "Ev1", "ask")]);
    down = true;
    await assert.rejects(async () => listeners.app_mention?.(args), /積めなかった/);
    await assert.rejects(onError(new Error("x")), /x/);
  });
});
