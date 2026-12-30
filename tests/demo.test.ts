import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { Hono } from "hono";
import { createDemoApp } from "../apps/site/src/demo/app.ts";
import { MESSAGES, type Messages } from "../apps/studio/src/web/messages.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { WorkflowStore } from "../packages/core/src/workflow/store.ts";
import { memoryFiles, readAllFiles } from "../packages/core/src/workflow/store-files.ts";
import { directoryFiles } from "../packages/core/src/workflow/store-fs.ts";

const WORKFLOWS = "apps/site/src/demo/workflows";

const json = (method: string, body: object) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** 文言の値をすべて集める（関数は代表的な引数で呼ぶ） */
const texts = (messages: Messages): string[] =>
  Object.entries(messages).flatMap(([key, value]) => {
    if (typeof value === "string") {
      return [value];
    }
    if (typeof value === "object") {
      return Object.values(value as Record<string, string>);
    }
    if (key === "skipCause") {
      return [
        messages.skipCause({ kind: "previous-failed" }),
        messages.skipCause({ kind: "stopped", by: "x" }),
        messages.skipCause({ kind: "condition-false" }),
      ];
    }
    if (key === "webhook") {
      return [messages.webhook("github", ["push"]), messages.webhook("github", undefined)];
    }
    // 数を受ける文言もあるので、文字列にも数にもなる値で呼ぶ
    return [(value as (...args: unknown[]) => string)(1, 2)];
  });

describe("デモ", () => {
  let app: Hono;
  let stop: () => void;
  let sources: Record<string, string>;

  before(async () => {
    // ビルドと同じ読み方で、同梱のワークフローを埋め込む
    sources = await readAllFiles(directoryFiles(WORKFLOWS));
    ({ app, stop } = await createDemoApp(sources));
  });
  after(() => stop());

  it("同梱のワークフローがどれも正しく読める", async () => {
    const store = new WorkflowStore(memoryFiles(sources));
    const entries = await store.list();
    assert.ok(entries.length > 0);
    for (const entry of entries) {
      assert.equal(entry.ok, true, `${entry.id} が読めない`);
    }
  });

  it("画面は英語で出る", async () => {
    const state = await (await app.request("/api/state")).json();
    assert.equal(state.locale, "en");
    assert.doesNotMatch(state.testRunNote, japanese);
    // 文言の英訳漏れ（日本語の文字）を拾う
    for (const text of texts(MESSAGES.en)) {
      assert.doesNotMatch(text, japanese, text);
    }
  });

  it("テスト実行では外に出ず、作り物の HTTP と LLM で最後まで動く", async () => {
    const response = await app.request(
      "/api/test",
      json("POST", { id: "github-incidents", source: sources["github-incidents"], payload: null }),
    );
    assert.equal(response.status, 200);
    const run = (await response.json()) as RunResult;
    const body = JSON.stringify(run);
    assert.equal(run.status, "succeeded");
    assert.match(body, /Sample incident/);
    assert.match(body, /Simulated reply/);
    assert.match(body, /"dryRun":true/);
    // スキップの理由は画面が英語の文言に直せる形で返る
    assert.ok(run.steps.some((step) => step.skip?.kind === "condition-false"));
  });

  it("日本語のサンプルと同じものがデモにもあり、アラートの見本は LLM の返答をスレッドに返す", async () => {
    const samples = await readAllFiles(directoryFiles("workflows"));
    assert.deepEqual(Object.keys(sources).sort(), Object.keys(samples).sort());
    for (const entry of await new WorkflowStore(memoryFiles(samples)).list()) {
      assert.equal(entry.ok, true, `${entry.id} が読めない`);
    }
    const body = { id: "alert-triage", source: sources["alert-triage"], payload: null };
    const response = await app.request("/api/test", json("POST", body));
    const run = (await response.json()) as RunResult;
    assert.equal(run.status, "succeeded");
    // 見本の入力は、定義の pattern に合うアラートの形
    assert.match(String(run.trigger.text), /^\[(ALERT|FIRING)/);
    const input = run.steps.at(-1)?.input as { text: string; threadTs?: string };
    assert.match(input.text, /Simulated reply/);
    assert.equal(input.threadTs, run.trigger.ts);
  });

  it("CI の失敗の見本は、失敗したジョブだけを集めて LLM に渡し、投稿する", async () => {
    const samples = await readAllFiles(directoryFiles("workflows"));
    for (const source of [sources["ci-failure"], samples["ci-failure"]]) {
      const body = { id: "ci-failure", source, payload: null };
      const response = await app.request("/api/test", json("POST", body));
      const run = (await response.json()) as RunResult;
      assert.equal(run.status, "succeeded", JSON.stringify(run.error));
      const input = (id: string) => JSON.stringify(run.steps.find((step) => step.id === id)?.input);
      assert.match(input("triage"), /Run tests/);
      // 成功したジョブは、空の要素としても残さない
      assert.doesNotMatch(input("triage"), /Run lint|null/);
      assert.match(input("post"), /example\/app.*Simulated reply.*actions\/runs\/1/);
    }
  });

  it("LLM の出力を固定すると、模擬の返答の代わりに Slack の投稿に使う", async () => {
    const pins = { summary: { text: "手で書いた要約" } };
    const response = await app.request(
      "/api/test",
      json("POST", { id: "github-incidents", source: sources["github-incidents"], pins }),
    );
    const run = (await response.json()) as RunResult;
    assert.equal(run.steps.find((step) => step.id === "summary")?.pinned, true);
    const post = run.steps.find((step) => step.id === "post");
    assert.match(JSON.stringify(post?.input), /手で書いた要約/);
  });

  it("同梱のどのワークフローを動かしても、本物の fetch を呼ばない", async (t) => {
    const real = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("外に出た");
    });
    for (const [id, source] of Object.entries(sources)) {
      for (const simulate of [false, true]) {
        const body = { id, source, payload: null, simulate };
        assert.equal((await app.request("/api/test", json("POST", body))).status, 200);
      }
    }
    assert.equal(real.mock.callCount(), 0);
    assert.equal((await (await app.request("/api/state")).json()).externalCalls, false);
  });

  it("workflow ステップで同梱の別のワークフローを呼び、呼んだ先の結果も返る", async () => {
    const response = await app.request(
      "/api/test",
      json("POST", { id: "recent-incidents", source: sources["recent-incidents"], payload: null }),
    );
    const run = (await response.json()) as RunResult;
    const call = run.steps.find((step) => step.calls !== undefined);
    assert.equal(call?.calls?.length, 3);
    // 新しい順に並べ替えた名前が後続の投稿に渡る
    assert.match(JSON.stringify(run), /slow Pages builds.*delayed Actions runs/s);
  });

  it("編集はメモリにだけ残る（Origin の確認なしで保存できる）", async () => {
    const source = (sources.hello ?? "").replace("Hi ", "Hey ");
    const saved = await app.request("/api/workflows/hello", json("PUT", { source }));
    assert.equal(saved.status, 200);
    const entry = await (await app.request("/api/workflows/hello")).json();
    assert.match(entry.source, /Hey /);
    assert.doesNotMatch(await readFile(join(WORKFLOWS, "hello.yaml"), "utf8"), /Hey /);
  });
});

describe("memoryFiles", () => {
  it("同じ id は作れず、無い id は上書きできない", async () => {
    const files = memoryFiles({ a: "x" });
    assert.equal(await files.create("a", "y"), false);
    assert.equal(await files.update("b", "y"), false);
    assert.equal(await files.update("a", "y"), true);
    assert.equal(await files.read("a"), "y");
  });
});
