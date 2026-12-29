import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { llmCost } from "../apps/studio/src/web/debug/llm-cost.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { fakeDeps, fakeLlm, load } from "./helpers.ts";

const inner = load("  - id: ask\n    type: llm\n    prompt: hi", "inner");
const workflow = load(`  - id: get
    type: http
    url: https://example.com
  - id: send
    type: http
    method: POST
    url: https://example.com
    sendInTest: true
  - id: each
    type: loop
    items: "{{ trigger.items }}"
    steps:
      - id: ask
        type: llm
        prompt: hi
  - id: call
    type: workflow
    workflow: inner
  - id: post
    type: slack.post
    channel: C1
    text: done
`);

const setup = () => {
  const deps = { ...fakeDeps(), llm: fakeLlm(), workflows: async () => inner };
  const history = new MemoryRunHistory();
  const run = (mode: "test" | "live", simulate: boolean): Promise<RunResult> =>
    createRunner(deps, history)(workflow, { items: [1] }, { mode, source: "ui", simulate });
  return { deps, run };
};

describe("外部を呼ばないテスト実行", () => {
  it("http・llm・Slack のどれも呼ばず（loop と呼んだ先も）、印を付けて最後まで動く", async () => {
    const { deps, run } = setup();
    const result = await run("test", true);
    assert.deepEqual([result.status, result.simulated], ["succeeded", true]);
    assert.deepEqual([deps.requests, deps.llm.requests, deps.posted], [[], [], []]);
  });

  it("実際に呼ぶテスト実行は、これまでどおり http と llm を呼ぶ", async () => {
    const { deps, run } = setup();
    const result = await run("test", false);
    assert.equal(result.simulated, undefined);
    assert.deepEqual([deps.requests.length, deps.llm.requests.length, deps.posted], [2, 2, []]);
  });

  it("本番の実行には効かない", async () => {
    const { deps, run } = setup();
    const result = await run("live", true);
    assert.equal(result.simulated, undefined);
    assert.deepEqual([deps.requests.length, deps.posted.length], [2, 1]);
  });
});

describe("LLM の料金の表示", () => {
  it("固定していない llm があれば出し、呼んだ先のことは分からないと出す", () => {
    assert.equal(llmCost(workflow, {}), "billed");
    assert.equal(llmCost(workflow, { ask: "x" }), "maybe");
    assert.equal(llmCost(workflow, { ask: "x", call: "y" }), null);
    assert.equal(llmCost(null, {}), null);
  });
});
