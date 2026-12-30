import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { fakeDeps, load } from "./helpers.ts";

const steps = `  - id: read
    type: http
    url: https://example.com/read
  - id: write
    type: http
    method: POST
    url: https://example.com/write
    body: "{}"
  - id: forced
    type: http
    method: POST
    url: https://example.com/forced
    sendInTest: true
`;

describe("テスト実行の http", () => {
  it("GET と sendInTest のステップだけ送り、ほかは送らずに dry-run と残す", async () => {
    const deps = fakeDeps();
    const run = await createRunner(deps, new MemoryRunHistory())(
      load(steps),
      {},
      { mode: "test", source: "ui" },
    );
    assert.equal(run.status, "succeeded");
    assert.deepEqual(
      deps.requests.map((request) => request.url),
      ["https://example.com/read", "https://example.com/forced"],
    );
    assert.deepEqual(run.steps[1]?.output, { status: null, ok: true, body: null, dryRun: true });
  });

  it("loop の中と、workflow ステップで呼んだ先の POST も送らない", async () => {
    const callee = load(
      `  - id: write
    type: http
    method: POST
    url: https://example.com/callee
`,
      "callee",
    );
    const workflow = load(`  - id: each
    type: loop
    items: "{{ trigger.items }}"
    steps:
      - id: write
        type: http
        method: POST
        url: https://example.com/loop
  - id: call
    type: workflow
    workflow: callee
`);
    const deps = {
      ...fakeDeps(),
      workflows: async (id: string) => (id === "callee" ? callee : null),
    };
    const run = await createRunner(deps, new MemoryRunHistory())(
      workflow,
      { items: [1, 2] },
      { mode: "test", source: "ui" },
    );
    assert.equal(run.status, "succeeded", run.error?.message);
    assert.deepEqual(deps.requests, []);
  });

  it("本番では全部送る", async () => {
    const deps = fakeDeps();
    await createRunner(deps, new MemoryRunHistory())(
      load(steps),
      {},
      { mode: "live", source: "slack" },
    );
    assert.equal(deps.requests.length, 3);
  });

  it("実行履歴を残せなくても実行の結果は返し、ワークフローの失敗とは別のログを出す", async (t) => {
    const errors = t.mock.method(console, "error", () => undefined);
    const broken = {
      add: async () => {
        throw new Error("disk full");
      },
      addIfMissing: async () => undefined,
      list: async () => [],
      get: async () => undefined,
    };
    const run = await createRunner(fakeDeps(), broken)(
      load(steps),
      {},
      { mode: "live", source: "slack" },
    );
    assert.equal(run.status, "succeeded");
    assert.equal(errors.mock.callCount(), 1);
    assert.match(String(errors.mock.calls[0]?.arguments[0]), /run\.history_failed.*disk full/);
  });

  it("一時的に残せなくても、やり直して 1 件だけ残す", async () => {
    const history = new MemoryRunHistory();
    let failures = 1;
    const flaky = {
      add: async (run: RunResult) => {
        await history.add(run);
        if (failures > 0) {
          failures -= 1;
          throw new Error("busy");
        }
      },
    };
    await createRunner(fakeDeps(), {
      ...flaky,
      addIfMissing: async () => undefined,
      list: async () => [],
      get: async () => undefined,
    })(load(steps), {}, { id: "job-1", mode: "live", source: "slack" });
    assert.deepEqual(
      (await history.list()).map(({ id }) => id),
      ["job-1"],
    );
  });
});
