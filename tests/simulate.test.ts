import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { llmCost } from "../apps/studio/src/web/debug/llm-cost.ts";
import { pinsBefore } from "../apps/studio/src/web/debug/pins.ts";
import { parseAllowedHosts } from "../packages/core/src/workflow/engine/http-policy.ts";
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

describe("外部を呼ばないテスト実行の、本番で失敗する書き方", () => {
  const simulate = (steps: string, deps: object = {}) =>
    createRunner({ ...fakeDeps(), ...deps }, new MemoryRunHistory())(
      load(steps),
      { items: Array.from({ length: 21 }, () => 1), url: "" },
      { mode: "test", source: "ui", simulate: true },
    );

  it("許可していない宛先は失敗にし、onError の中でも外を呼ばない", async () => {
    const deps = { ...fakeDeps(), http: { allowedHosts: parseAllowedHosts("api.test") } };
    const steps = `  - id: get
    type: http
    url: https://other.test
onError:
  - id: tell
    type: http
    method: POST
    url: https://api.test
    sendInTest: true
  - id: ask
    type: llm
    prompt: why
`;
    const run = await simulate(steps, deps);
    assert.match(run.error?.message ?? "", /許可していない宛先/);
    assert.deepEqual(
      run.onError?.map(({ status }) => status),
      ["succeeded", "succeeded"],
    );
    assert.deepEqual(deps.requests, []);
    // 模擬の値が空で URL にならないときは、宛先の違反とはみなさない
    const empty = await simulate(
      '  - id: get\n    type: http\n    url: "{{ trigger.url }}/x"\n',
      deps,
    );
    assert.equal(empty.status, "succeeded");
  });

  it("llm の回数の上限は、模擬の実行でも数える", async () => {
    const run = await simulate(
      '  - id: each\n    type: loop\n    items: "{{ trigger.items }}"\n    steps:\n      - id: ask\n        type: llm\n        prompt: hi\n',
    );
    assert.match(run.error?.message ?? "", /20 回まで/);
  });
});

describe("LLM の料金の表示", () => {
  it("「このステップだけ試す」で固定が外れる分も数え、固定した loop の中は数えない", () => {
    const pinned = { ask: "x", call: "y" };
    const path = "steps.2.steps.0";
    assert.equal(llmCost(workflow, pinsBefore(workflow, path, null, pinned), path), "billed");
    assert.equal(llmCost(workflow, { each: [] }), "maybe");
    assert.equal(llmCost(workflow, {}, "steps.1"), null);
    assert.equal(llmCost(workflow, {}, "steps.2"), "billed");
  });

  it("固定していない llm があれば出し、呼んだ先のことは分からないと出す", () => {
    assert.equal(llmCost(workflow, {}), "billed");
    assert.equal(llmCost(workflow, { ask: "x" }), "maybe");
    assert.equal(llmCost(workflow, { ask: "x", call: "y" }), null);
    assert.equal(llmCost(null, {}), null);
  });
});
