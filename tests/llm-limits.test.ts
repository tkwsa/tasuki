import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { d1Batch } from "../apps/cloudflare/src/d1-batch.ts";
import { openRunState } from "../apps/worker/src/run-state.ts";
import {
  type LlmClient,
  LlmLimitError,
  type LlmRequest,
  runWorkflow,
} from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { recordRun } from "../packages/core/src/workflow/run-record.ts";
import { createAnthropicLlm } from "../packages/llm/src/anthropic.ts";
import { limitFromEnv } from "../packages/llm/src/from-env.ts";
import { type Ledger, sqlLedger } from "../packages/llm/src/ledger.ts";
import { limitConcurrency } from "../packages/llm/src/limit.ts";
import { LlmApiError, toApiError } from "../packages/llm/src/llm-error.ts";
import { microDollars, pricesFrom } from "../packages/llm/src/prices.ts";
import { limitShared } from "../packages/llm/src/shared-limit.ts";
import { type SqlBatch, sqliteBatch } from "../packages/llm/src/sql-batch.ts";
import { fakeD1 } from "./fake-workflows.ts";
import { fakeDeps, fakeLlm, load } from "./helpers.ts";

const memory = (): SqlBatch => sqliteBatch(new DatabaseSync(":memory:"));
// m は入力も出力も 1 トークン 1 マイクロドル
const prices = { m: { input: 1, output: 1 } };
const request: LlmRequest = {
  model: "m",
  prompt: "12345",
  // 見積もりは 5 バイト + 50 + 45 = 100
  maxTokens: 45,
  timeoutMs: 1000,
  maxRetries: 0,
};
const spent = async (batch: SqlBatch) => {
  const sql =
    "SELECT json_object('cost', SUM(cost), 'open', SUM(open), 'calls', COUNT(*)) AS result FROM llm_calls";
  const rows = await batch([{ sql, values: [] }]);
  return JSON.parse(String(rows[0]?.[0]?.result)) as { cost: number; open: number; calls: number };
};
const failsWith = (failure: string) => (error: unknown) =>
  error instanceof LlmLimitError && error.failure === failure;
/** 終わらせるまで待つ LLM */
const heldLlm = () => {
  const finish: (() => void)[] = [];
  const inner = fakeLlm();
  const client: LlmClient = {
    complete: (asked) =>
      new Promise((done) => {
        finish.push(() => done(inner.complete(asked)));
      }),
  };
  return { client, finish, requests: inner.requests };
};
const until = async (ready: () => boolean) => {
  while (!ready()) {
    await new Promise((done) => setTimeout(done, 5));
  }
};
const withEnv = <T>(values: Record<string, string>, work: () => T): T => {
  const before = { ...process.env };
  Object.assign(process.env, values);
  try {
    return work();
  } finally {
    for (const name of Object.keys(values)) {
      if (before[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = before[name];
      }
    }
  }
};

describe("共有の記録", () => {
  for (const [name, open] of [
    ["SQLite", memory],
    ["D1", () => d1Batch(fakeD1())],
  ] as const) {
    it(`${name}: 別々の実行からでも、枠と予算を超えて予約できない`, async () => {
      const batch = open();
      const limits = { concurrency: 2, dailyBudget: 0 };
      const ledgers = [1, 2, 3, 4].map(() => sqlLedger(batch, limits));
      const states = await Promise.all(
        ledgers.map((ledger, n) => ledger.reserve({ id: String(n), cost: 0, leaseMs: 1000 })),
      );
      assert.equal(states.filter((state) => state === "reserved").length, 2);
      assert.equal(states.filter((state) => state === "busy").length, 2);

      const budgeted = [5, 6, 7, 8].map((id) =>
        sqlLedger(batch, { concurrency: 0, dailyBudget: 100 }).reserve({
          id: String(id),
          cost: 40,
          leaseMs: 1000,
        }),
      );
      const results = await Promise.all(budgeted);
      assert.equal(results.filter((state) => state === "reserved").length, 2);
      assert.equal(results.filter((state) => state === "over-budget").length, 2);
      assert.equal((await spent(batch)).cost, 80);
    });
  }

  it("同じ id の予約は 1 件のまま。返せるのは自分の枠だけ", async () => {
    const ledger = sqlLedger(memory(), { concurrency: 1, dailyBudget: 0 });
    const first = { id: "a", cost: 0, leaseMs: 1000 };
    assert.equal(await ledger.reserve(first), "reserved");
    assert.equal(await ledger.reserve(first), "reserved");
    await ledger.settle("b", 0);
    assert.equal(await ledger.reserve({ ...first, id: "b" }), "busy");
    await ledger.settle("a", 0);
    assert.equal(await ledger.reserve({ ...first, id: "b" }), "reserved");
  });

  it("期限が切れた枠は空き、費用は残る。遅れて返しても、ほかの枠は空かない", async () => {
    const clock = { now: Date.parse("2026-12-30T00:00:00Z") };
    const batch = memory();
    const ledger = sqlLedger(batch, { concurrency: 1, dailyBudget: 100 }, () => clock.now);
    await ledger.reserve({ id: "dead", cost: 60, leaseMs: 1000 });
    clock.now += 1001;
    assert.equal(await ledger.reserve({ id: "big", cost: 60, leaseMs: 1000 }), "over-budget");
    assert.equal(await ledger.reserve({ id: "next", cost: 40, leaseMs: 1000 }), "reserved");
    await ledger.settle("dead", undefined);
    assert.equal(await ledger.reserve({ id: "third", cost: 0, leaseMs: 1000 }), "busy");
    assert.equal((await spent(batch)).cost, 100);
    // 日付（UTC）が変わると、予算は最初から
    clock.now += 24 * 60 * 60 * 1000;
    assert.equal(await ledger.reserve({ id: "big", cost: 100, leaseMs: 1000 }), "reserved");
  });

  it("一時的に届かなければやり直し、だめなら投げる", async () => {
    const batch = memory();
    let failures = 1;
    const flaky: SqlBatch = async (statements) => {
      if (failures > 0) {
        failures -= 1;
        throw new Error("D1 down");
      }
      return batch(statements);
    };
    const ledger = sqlLedger(flaky, { concurrency: 1, dailyBudget: 0 });
    assert.equal(await ledger.reserve({ id: "a", cost: 0, leaseMs: 1000 }), "reserved");
    failures = 10;
    await assert.rejects(ledger.reserve({ id: "b", cost: 0, leaseMs: 1000 }), /D1 down/);
  });
});

describe("共有の上限を付けた llm", () => {
  const limited = (client: LlmClient, batch: SqlBatch, { concurrency = 0, budget = 0, wait = 0 }) =>
    limitShared(client, {
      ledger: sqlLedger(batch, { concurrency, dailyBudget: budget }),
      prices,
      maxWaitMs: wait,
    });

  it("成功したら使った量で精算し、枠を返す", async () => {
    const batch = memory();
    const llm = limited(fakeLlm(), batch, { concurrency: 1, budget: 100 });
    await llm.complete(request);
    assert.deepEqual(await spent(batch), { cost: 2, open: 0, calls: 1 });
    // 予約は多めなので、残りが足りないと呼ぶ前に止まる
    await assert.rejects(llm.complete(request), failsWith("llm-budget"));
  });

  it("失敗しても枠を返す。断られたら費用は 0、分からなければ予約した額（再試行の分も）のまま", async () => {
    for (const [free, cost] of [
      [true, 0],
      [false, 300],
    ] as const) {
      const batch = memory();
      const failing: LlmClient = {
        complete: async () => {
          throw new LlmApiError("boom", free);
        },
      };
      const llm = limited(failing, batch, { concurrency: 1, budget: 1000 });
      await assert.rejects(llm.complete({ ...request, maxRetries: 2 }), /boom/);
      assert.deepEqual(await spent(batch), { cost, open: 0, calls: 1 });
    }
  });

  it("枠が空かなければ、決めた時間で諦めて呼ばない", async () => {
    const batch = memory();
    const { client, finish, requests } = heldLlm();
    const first = limited(client, batch, { concurrency: 1 }).complete(request);
    await until(() => finish.length === 1);
    const other = limited(client, batch, { concurrency: 1, wait: 30 });
    await assert.rejects(other.complete(request), failsWith("llm-wait"));
    finish[0]?.();
    await first;
    assert.equal(requests.length, 1);
    assert.equal((await spent(batch)).open, 0);
  });

  it("枠が空けば続け、待っている間に止めると抜ける", { timeout: 5000 }, async () => {
    const batch = memory();
    const { client, finish } = heldLlm();
    const llm = () => limited(client, batch, { concurrency: 1, wait: 4000 });
    const first = llm().complete(request);
    await until(() => finish.length === 1);
    const controller = new AbortController();
    const stopped = llm().complete(request, undefined, controller.signal);
    const second = llm().complete(request);
    controller.abort(new Error("stop"));
    await assert.rejects(stopped, /stop/);
    finish[0]?.();
    await first;
    await until(() => finish.length === 2);
    finish[1]?.();
    await second;
    assert.deepEqual(await spent(batch), { cost: 4, open: 0, calls: 2 });
  });

  it("記録を確かめている間に止めても、待たずに抜ける", { timeout: 500 }, async () => {
    const controller = new AbortController();
    const llm = limitShared(fakeLlm(), {
      ledger: {
        reserve: async () => {
          controller.abort(new Error("stop"));
          return "busy";
        },
        settle: async () => undefined,
      },
      maxWaitMs: 60_000,
    });
    await assert.rejects(llm.complete(request, undefined, controller.signal), /stop/);
  });

  it("古い記録は、動き続けていても日付が変わったら消す", async () => {
    const clock = { now: Date.parse("2026-01-01T00:00:00Z") };
    const batch = memory();
    const ledger = sqlLedger(batch, { concurrency: 0, dailyBudget: 0 }, () => clock.now);
    await ledger.reserve({ id: "old", cost: 1, leaseMs: 1000 });
    clock.now += 41 * 24 * 60 * 60 * 1000;
    await ledger.reserve({ id: "new", cost: 1, leaseMs: 1000 });
    assert.equal((await spent(batch)).calls, 1);
  });

  it("呼んでいる途中で止めたら枠を返し、費用は予約した額のまま", async () => {
    const batch = memory();
    const controller = new AbortController();
    const hanging: LlmClient = {
      complete: (_request, _onText, signal) =>
        new Promise((_done, reject) => {
          signal?.addEventListener("abort", () => reject(new LlmApiError("aborted", false)));
          controller.abort();
        }),
    };
    const llm = limited(hanging, batch, { concurrency: 1, budget: 1000 });
    await assert.rejects(llm.complete(request, undefined, controller.signal), /aborted/);
    assert.deepEqual(await spent(batch), { cost: 100, open: 0, calls: 1 });
  });

  it("記録に届かなければ呼ばない。返すときだけ届かなくても、結果は変えない", async () => {
    const inner = fakeLlm();
    const down = async () => {
      throw new Error("D1 down");
    };
    const broken = (ledger: Partial<Ledger>) =>
      limitShared(inner, {
        ledger: { reserve: async () => "reserved", settle: async () => undefined, ...ledger },
        prices,
        maxWaitMs: 0,
      });
    await assert.rejects(
      broken({ reserve: down }).complete(request),
      failsWith("llm-limit-unavailable"),
    );
    assert.equal(inner.requests.length, 0);
    assert.equal((await broken({ settle: down }).complete(request)).text, request.prompt);
  });

  it("価格の分からないモデルは、予算を確かめられないので呼ばない", async () => {
    const inner = fakeLlm();
    const llm = limited(inner, memory(), { budget: 1000 });
    await assert.rejects(llm.complete({ ...request, model: "x" }), failsWith("llm-budget"));
    assert.equal(inner.requests.length, 0);
  });
});

describe("使った量の精算", () => {
  const message = (model: string, iterations: object[] | null) => ({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text: "ok" }],
    stop_reason: "end_turn",
    usage: { input_tokens: 10, output_tokens: 20, iterations },
  });
  const call = async (body: object, model = "claude-haiku-4-5") => {
    const batch = memory();
    const client = new Anthropic({ apiKey: "x", fetch: async () => Response.json(body) });
    const llm = limitShared(createAnthropicLlm(client), {
      ledger: sqlLedger(batch, { concurrency: 0, dailyBudget: 1_000_000 }),
      prices: pricesFrom(""),
      maxWaitMs: 0,
    });
    await llm.complete({ ...request, model });
    return (await spent(batch)).cost;
  };

  it("応答のモデル名に日付が付いていても、単価を引く", async () => {
    assert.equal(await call(message("claude-haiku-4-5-20251001", null)), 10 * 1 + 20 * 5);
  });

  it("断ってほかのモデルに代わったら、両方の分をそれぞれの単価で足す", async () => {
    const iterations = [
      { type: "message", model: "claude-opus-5-5", input_tokens: 10, output_tokens: 1 },
      { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 10, output_tokens: 20 },
    ];
    const cost = await call(message("claude-opus-4-8", iterations), "claude-opus-5-5");
    assert.equal(cost, 10 * 4 + 20 + 10 * 5 + 20 * 25);
  });

  it("単価の分からないモデルが答えたら、予約した額のまま残して知らせる", async (t) => {
    const warn = t.mock.method(console, "warn", () => undefined);
    assert.equal(await call(message("claude-next", null)), 55 * 1 + 45 * 5);
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /llm\.price_unknown.*claude-next/);
  });

  it("認証情報が無い・4xx なら費用は 0、5xx なら分からない", async () => {
    const free = async (code: number) => {
      const respond = async () => Response.json({ type: "error", error: {} }, { status: code });
      const llm = createAnthropicLlm(new Anthropic({ apiKey: "x", fetch: respond }));
      const error = await llm.complete(request).catch((caught: unknown) => caught);
      assert.ok(error instanceof LlmApiError);
      return error.free;
    };
    assert.equal(await free(400), true);
    assert.equal(await free(429), true);
    assert.equal(await free(500), false);
    assert.equal(toApiError(new Anthropic.CredentialsError("none")).free, true);
  });
});

describe("llm の上限の設定", () => {
  it("価格は上書きでき、長い入力は別の単価になる。書き間違いは止める", () => {
    const custom = pricesFrom('{"x": {"input": 2, "output": 3}}');
    assert.equal(microDollars(custom, "x", 10, 10), 50);
    assert.equal(microDollars(custom, "claude-haiku-5-5", 100_000, 0), 10_000);
    assert.equal(microDollars(custom, "claude-haiku-5-5", 200_000, 0), 100_000);
    assert.equal(microDollars(custom, "constructor", 1, 1), undefined);
    for (const raw of ["{", '{"x": {"input": -1, "output": 1}}', '{"x": 1}']) {
      assert.throws(() => pricesFrom(raw), /LLM_PRICES/);
    }
  });

  it("置き場所が無いのに共有の上限を書いたら止める。書かなければ記録を使わない", async () => {
    assert.throws(
      () => withEnv({ LLM_SHARED_CONCURRENCY: "2" }, () => limitFromEnv(fakeLlm(), null)),
      /Firestore/,
    );
    assert.throws(
      () => withEnv({ LLM_DAILY_BUDGET_USD: "0" }, () => limitFromEnv(fakeLlm(), memory())),
      /LLM_DAILY_BUDGET_USD/,
    );
    assert.throws(
      () => withEnv({ LLM_MAX_WAIT_SECONDS: "9999999" }, () => limitFromEnv(fakeLlm(), null)),
      /86400/,
    );
    const plain = limitFromEnv(fakeLlm(), async () => assert.fail("使わないはず"));
    await plain.complete(request);
    const url = "firestore://projects/p/databases/d";
    assert.equal(openRunState({ RUNS_DB: url }).sql, null);
  });

  it("RUNS_DB のファイルに記録し、予算を超えたら呼ばない", async () => {
    const { sql } = openRunState({ RUNS_DB: "memory" });
    assert.ok(sql);
    const inner = fakeLlm();
    const llm = withEnv(
      { LLM_DAILY_BUDGET_USD: "0.0001", LLM_PRICES: '{"m": {"input": 1, "output": 1}}' },
      () => limitFromEnv(inner, sql),
    );
    await llm.complete(request);
    await assert.rejects(llm.complete(request), failsWith("llm-budget"));
    assert.equal(inner.requests.length, 1);
  });

  it("プロセス内の枠も、決めた時間で諦める", { timeout: 1000 }, async () => {
    const { client, finish } = heldLlm();
    const llm = limitConcurrency(client, 1, 20);
    const first = llm.complete(request);
    await assert.rejects(llm.complete(request), failsWith("llm-wait"));
    finish[0]?.();
    await first;
    const third = llm.complete(request);
    await until(() => finish.length === 2);
    finish[1]?.();
    await third;
  });
});

describe("llm の失敗の理由", () => {
  const workflow = load(
    "  - id: a\n    type: llm\n    prompt: hello\n    maxTokens: 10\n  - id: b\n    type: llm\n    prompt: hello\n    maxTokens: 10\n",
  );
  const live = { mode: "live", source: "ui" } as const;

  it("1 回の実行のトークンの上限を、呼ぶ前に確かめる", async () => {
    const llm = fakeLlm();
    // 見積もりは 5 バイト + 50 + 10 = 65。1 回目に使ったのは 2 なので、2 回目は 2 + 65 で超える
    const run = await runWorkflow(workflow, {}, live, {
      ...fakeDeps(),
      llm,
      llmMaxTokensPerRun: 66,
    });
    assert.equal(llm.requests.length, 1);
    assert.equal(run.steps[1]?.failure, "llm-tokens");
    const enough = await runWorkflow(workflow, {}, live, {
      ...fakeDeps(),
      llm: fakeLlm(),
      llmMaxTokensPerRun: 67,
    });
    assert.equal(enough.status, "succeeded");
  });

  it("API の失敗と上限を、履歴とログで見分ける", async (t) => {
    const lines = t.mock.method(console, "error", () => undefined);
    const failures = [
      [new LlmApiError("500", false), "llm-api"],
      [new LlmLimitError("llm-budget", "超える"), "llm-budget"],
      [new LlmLimitError("llm-wait", "空かない"), "llm-wait"],
    ] as const;
    for (const [error, failure] of failures) {
      const llm: LlmClient = {
        complete: async () => {
          throw error;
        },
      };
      const run = await runWorkflow(workflow, {}, live, { ...fakeDeps(), llm });
      assert.equal(run.steps[0]?.failure, failure);
      await recordRun(new MemoryRunHistory(), run);
      assert.match(String(lines.mock.calls.at(-1)?.arguments[0]), new RegExp(`failure=${failure}`));
    }
  });

  it("loop と workflow の中の失敗も、外のステップとログに理由が出る", async (t) => {
    const lines = t.mock.method(console, "error", () => undefined);
    const loop = load(
      '  - id: a\n    type: loop\n    items: "{{ trigger.items }}"\n    steps:\n      - { id: ask, type: llm, prompt: x }\n',
    );
    const caller = load("  - id: a\n    type: workflow\n    workflow: other\n");
    const other = load("  - { id: ask, type: llm, prompt: x }\n", "other");
    const deps = { ...fakeDeps(), llm: fakeLlm(), workflows: async () => other };
    const looped = await runWorkflow(loop, { items: [1, 2] }, live, {
      ...deps,
      llmMaxCallsPerRun: 1,
    });
    const called = await runWorkflow(caller, {}, live, { ...deps, llmMaxCallsPerRun: 0 });
    for (const run of [looped, called]) {
      assert.equal(run.steps[0]?.failure, "llm-calls");
      assert.deepEqual(Object.keys(run.error ?? {}), ["stepId", "message"]);
      await recordRun(new MemoryRunHistory(), run);
      assert.match(String(lines.mock.calls.at(-1)?.arguments[0]), /failure=llm-calls/);
    }
  });

  it("模擬の実行では、共有の枠も予算も使わない", async () => {
    const llm = limitShared(fakeLlm(), {
      ledger: {
        reserve: async () => assert.fail("予約した"),
        settle: async () => assert.fail("精算した"),
      },
      prices,
      maxWaitMs: 0,
    });
    const options = { mode: "test", source: "ui", simulate: true } as const;
    const deps = { ...fakeDeps(), llm, simulate: true };
    assert.equal((await runWorkflow(workflow, {}, options, deps)).status, "succeeded");
  });
});
