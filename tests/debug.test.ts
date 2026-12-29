import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createUiApp } from "../apps/studio/src/server/app.ts";
import { pinsBefore } from "../apps/studio/src/web/debug/pins.ts";
import {
  type LlmClient,
  type RunEvent,
  type RunResult,
  runWorkflow,
} from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { WorkflowStore } from "../packages/core/src/workflow/store.ts";
import { directoryFiles } from "../packages/core/src/workflow/store-fs.ts";
import { fakeDeps, fakeLlm, load, loadWorkflow } from "./helpers.ts";

const source = `id: debug
name: Debug
trigger:
  type: command
  command: /debug
steps:
  - id: ask
    type: llm
    prompt: "say {{ trigger.text }}"
  - id: compose
    type: template
    text: "got {{ steps.ask.text }}"
  - id: each
    type: loop
    items: "{{ trigger.items }}"
    steps:
      - id: line
        type: template
        text: "{{ item }}"
  - id: done
    type: template
    text: end
`;

const workflow = loadWorkflow(source);
const trigger = { text: "hi", items: [1, 2] };
const test = { mode: "test", source: "ui" } as const;

const ids = (run: RunResult) => run.steps.map((step) => `${step.id}:${step.status}`);

describe("テスト実行のデバッグ", () => {
  it("固定した出力のステップは動かさず、後続はその値を使う", async () => {
    const llm = fakeLlm();
    const deps = { ...fakeDeps(), llm };
    const pins = { ask: { text: "pinned" } };
    const run = await runWorkflow(workflow, trigger, { ...test, debug: { pins } }, deps);
    assert.equal(llm.requests.length, 0);
    assert.equal(run.steps[0]?.pinned, true);
    assert.deepEqual(run.steps[1]?.output, { text: "got pinned" });
  });

  it("本番の実行では固定した出力と until を使わない", async () => {
    const llm = fakeLlm();
    const debug = { pins: { ask: { text: "pinned" } }, until: "ask" };
    const run = await runWorkflow(
      workflow,
      trigger,
      { mode: "live", source: "ui", debug },
      {
        ...fakeDeps(),
        llm,
      },
    );
    assert.equal(llm.requests.length, 1);
    assert.deepEqual(ids(run), [
      "ask:succeeded",
      "compose:succeeded",
      "each:succeeded",
      "done:succeeded",
    ]);
  });

  it("until のステップまで動かし、残りは理由付きで飛ばす（成功のまま）", async () => {
    const deps = { ...fakeDeps(), llm: fakeLlm() };
    const run = await runWorkflow(
      workflow,
      trigger,
      { ...test, debug: { until: "compose" } },
      deps,
    );
    assert.equal(run.status, "succeeded");
    assert.deepEqual(ids(run), [
      "ask:succeeded",
      "compose:succeeded",
      "each:skipped",
      "done:skipped",
    ]);
    assert.deepEqual(run.steps[2]?.skip, { kind: "until", by: "compose" });
  });

  it("until のステップが動かなくても（if が偽・loop の要素が 0 件）、そこを過ぎたら止める", async () => {
    const skipped = loadWorkflow(
      source.replace(
        '    text: "got {{ steps.ask.text }}"',
        '    text: x\n    if:\n      value: ""\n      exists: true',
      ),
    );
    const llm = fakeLlm();
    const run = await runWorkflow(
      skipped,
      trigger,
      { ...test, debug: { until: "compose" } },
      { ...fakeDeps(), llm },
    );
    assert.deepEqual(ids(run), [
      "ask:succeeded",
      "compose:skipped",
      "each:skipped",
      "done:skipped",
    ]);
    const empty = await runWorkflow(
      workflow,
      { ...trigger, items: [] },
      { ...test, debug: { until: "line" } },
      {
        ...fakeDeps(),
        llm,
      },
    );
    assert.deepEqual(ids(empty).slice(2), ["each:succeeded", "done:skipped"]);
  });

  it("このステップだけ試すときは、自分と自分を中に持つ loop の固定を外し、前は最後の出力を使う", () => {
    const last = {
      steps: [
        { id: "ask", type: "llm", status: "succeeded", output: { text: "x" }, durationMs: 0 },
      ],
    } as unknown as RunResult;
    const pins = pinsBefore(workflow, "steps.2.steps.0", last, { each: [], line: "p", done: "d" });
    assert.deepEqual(pins, { ask: { text: "x" }, done: "d" });
  });

  it("途中経過を流し、流せる LLM は文字を少しずつ流す", async () => {
    const events: RunEvent[] = [];
    const llm = {
      ...fakeLlm(),
      async complete(_request: { prompt: string }, onText?: (text: string) => void) {
        onText?.("a");
        onText?.("b");
        return {
          text: "ab",
          model: "m",
          stopReason: "end_turn",
          usage: { inputTokens: 1, outputTokens: 2 },
        };
      },
    };
    const debug = { onEvent: (event: RunEvent) => events.push(event) };
    await runWorkflow(workflow, trigger, { ...test, debug }, { ...fakeDeps(), llm });
    const kinds = events.map((event) => `${event.type}:${event.id}`);
    assert.deepEqual(kinds.slice(0, 4), [
      "step-start:ask",
      "llm-text:ask",
      "llm-text:ask",
      "step-end:ask",
    ]);
    // loop の中のステップも要素ごとに流す
    assert.equal(kinds.filter((kind) => kind === "step-end:line").length, 2);
    assert.equal(kinds.at(-1), "step-end:done");
  });
});

describe("テスト実行の中止", () => {
  /** signal が中止になるまで返らない LLM */
  const hanging = () => ({
    complete: (_request: object, _onText?: (text: string) => void, signal?: AbortSignal) =>
      new Promise<never>((_done, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  });
  const guarded = loadWorkflow(`${source}onError:
  - id: report
    type: slack.post
    text: failed
`);

  it("待っている llm を打ち切り、残りも onError も動かさない", async () => {
    const deps = { ...fakeDeps(), llm: hanging() };
    const controller = new AbortController();
    const running = runWorkflow(
      guarded,
      trigger,
      { ...test, debug: { signal: controller.signal } },
      deps,
    );
    controller.abort();
    const run = await running;
    assert.deepEqual(ids(run), ["ask:failed", "compose:skipped", "each:skipped", "done:skipped"]);
    assert.deepEqual(run.error, { stepId: "ask", message: "テスト実行を途中で止めた" });
    assert.equal(run.onError, undefined);
    assert.equal(run.cause, "cancelled");
  });

  it("onError の途中で止めても、失敗の理由は元のステップの失敗のまま", async () => {
    const controller = new AbortController();
    const failing = loadWorkflow(
      "id: f\nname: f\ntrigger: { type: command, command: /f }\nsteps:\n  - id: s\n    type: fail\n    message: broken\nonError:\n  - id: ask\n    type: llm\n    prompt: why\n",
    );
    const onEvent = (event: { type: string; id: string }) => {
      if (event.type === "step-start" && event.id === "ask") {
        setImmediate(() => controller.abort());
      }
    };
    const run = await runWorkflow(
      failing,
      trigger,
      { ...test, debug: { signal: controller.signal, onEvent } },
      { ...fakeDeps(), llm: hanging() },
    );
    assert.equal(run.onError?.[0]?.status, "failed");
    assert.deepEqual([run.error?.message, run.cause], ["broken", undefined]);
  });

  it("呼んだ先と loop の中でも、http を打ち切って次へ進まない", async () => {
    const inner = load(
      "  - id: get\n    type: http\n    url: https://example.com\n  - id: after\n    type: http\n    url: https://example.com",
      "inner",
    );
    const outer = load(
      '  - id: each\n    type: loop\n    items: "{{ trigger.items }}"\n    steps:\n      - id: call\n        type: workflow\n        workflow: inner',
    );
    const controller = new AbortController();
    let requests = 0;
    const hangingFetch = ((_url: string, init?: RequestInit) => {
      requests += 1;
      return new Promise((_done, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        setImmediate(() => controller.abort());
      });
    }) as typeof fetch;
    const run = await runWorkflow(
      outer,
      trigger,
      { ...test, debug: { signal: controller.signal } },
      { ...fakeDeps(), fetch: hangingFetch, workflows: async () => inner },
    );
    assert.equal(run.status, "failed");
    assert.match(run.error?.message ?? "", /途中で止めた/);
    assert.equal(requests, 1);
  });

  it("本番の実行は、合図があっても止まらない", async () => {
    const run = await runWorkflow(
      workflow,
      trigger,
      { mode: "live", source: "ui", debug: { signal: AbortSignal.abort() } },
      { ...fakeDeps(), llm: fakeLlm() },
    );
    assert.equal(run.status, "succeeded");
  });
});

describe("テスト実行の API", () => {
  const setup = async () => {
    const dir = await mkdtemp(join(tmpdir(), "tasuki-debug-"));
    await writeFile(join(dir, "debug.yaml"), source);
    const history = new MemoryRunHistory();
    return createUiApp({
      store: new WorkflowStore(directoryFiles(dir)),
      history,
      run: createRunner({ ...fakeDeps(), llm: fakeLlm() }, history),
      jobs: () => [],
      slackConnected: () => false,
      allowedHosts: ["localhost:80"],
    });
  };
  const post = (body: object) => ({
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ id: "debug", source, payload: trigger, ...body }),
  });

  it("stream なら途中経過を SSE で流し、最後に結果を送る", async () => {
    const app = await setup();
    const response = await app.request("/api/test", post({ stream: true, until: "compose" }));
    assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
    const text = await response.text();
    assert.match(text, /event: event\ndata: \{"type":"step-start","id":"ask"/);
    const result = text.split("event: result\ndata: ")[1] ?? "";
    const run = JSON.parse(result.trim()) as RunResult;
    assert.deepEqual(ids(run).slice(2), ["each:skipped", "done:skipped"]);
  });

  it("途中経過を読むのをやめると、実行を止めて履歴に残す", { timeout: 5000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "tasuki-debug-"));
    const history = new MemoryRunHistory();
    const llm: LlmClient = {
      complete: (_request, onText, signal) =>
        new Promise((_done, reject) => {
          onText?.("a");
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    };
    const app = createUiApp({
      store: new WorkflowStore(directoryFiles(dir)),
      history,
      run: createRunner({ ...fakeDeps(), llm }, history),
      jobs: () => [],
      slackConnected: () => false,
      allowedHosts: ["localhost:80"],
    });
    const response = await app.request("/api/test", post({ stream: true }));
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    while ((await history.list()).length === 0) {
      await new Promise((done) => setImmediate(done));
    }
    const [run] = await history.list();
    assert.match(run?.error?.message ?? "", /途中で止めた/);
  });

  it("実行が例外で止まったら、理由を error として送る", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tasuki-debug-"));
    const app = createUiApp({
      store: new WorkflowStore(directoryFiles(dir)),
      history: new MemoryRunHistory(),
      run: async () => {
        throw new Error("boom");
      },
      jobs: () => [],
      slackConnected: () => false,
      allowedHosts: ["localhost:80"],
    });
    const text = await (await app.request("/api/test", post({ stream: true }))).text();
    assert.match(text, /event: error\ndata: boom/);
  });

  it("pins と until の形が違えば 422", async () => {
    const app = await setup();
    assert.equal((await app.request("/api/test", post({ pins: [1] }))).status, 422);
    assert.equal((await app.request("/api/test", post({ until: 1 }))).status, 422);
    const pinned = await app.request("/api/test", post({ pins: { ask: { text: "x" } } }));
    assert.equal(((await pinned.json()) as RunResult).steps[0]?.pinned, true);
  });
});
