import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import { openRunState } from "../apps/worker/src/run-state.ts";
import { claimOrRun } from "../packages/core/src/jobs/claim-or-run.ts";
import { createJobStore, LEASE_MS } from "../packages/core/src/jobs/create-job-store.ts";
import { createJobHandler } from "../packages/core/src/jobs/handle-job.ts";
import type { Job } from "../packages/core/src/jobs/job.ts";
import { sqliteJobRecords } from "../packages/core/src/jobs/job-records-sqlite.ts";
import type { JobRecords, JobStore } from "../packages/core/src/jobs/job-store.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import type { RunHistory } from "../packages/core/src/workflow/history.ts";
import { SqliteRunHistory } from "../packages/core/src/workflow/history-sqlite.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { createFirestore } from "../packages/gcp/src/firestore.ts";
import { firestoreJobRecords } from "../packages/gcp/src/job-records.ts";
import { firestoreRunHistory } from "../packages/gcp/src/run-history.ts";
import { fakeFirestore } from "./fake-firestore.ts";
import { fakeDeps, load } from "./helpers.ts";

const START = Date.parse("2026-12-30T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const job: Job = { id: "job-1", workflowId: "wf", trigger: { text: "hi" }, source: "slack" };
const DOCUMENTS = "https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents";

const quiet = (t: TestContext) => {
  for (const level of ["info", "warn", "error"] as const) {
    t.mock.method(console, level, () => undefined);
  }
};

/** 同じ置き場所を見る worker() を何台でも作れる */
type Setup = {
  records: JobRecords;
  history: RunHistory;
  clock: { now: number };
  worker: () => JobStore;
};

const setup = (open: (now: () => number) => [JobRecords, RunHistory]): Setup => {
  const clock = { now: START };
  const now = () => clock.now;
  const [records, history] = open(now);
  return { records, history, clock, worker: () => createJobStore({ records, history, now }) };
};

const firestore = () => {
  const fake = fakeFirestore();
  const db = createFirestore(DOCUMENTS, fake.send, async () => "token");
  const made = setup((now) => [firestoreJobRecords(db), firestoreRunHistory(db, now)]);
  return { ...made, fake };
};

const STORES: Record<string, () => Setup> = {
  SQLite: () =>
    setup((now) => [
      sqliteJobRecords(new DatabaseSync(":memory:"), now),
      new SqliteRunHistory(":memory:"),
    ]),
  Firestore: firestore,
};

const result = (id: string, status: RunResult["status"] = "succeeded"): RunResult =>
  ({ id, workflowId: "wf", status, steps: [] }) as unknown as RunResult;

/** 投稿を 1 つするワークフローを、jobs で押さえながら動かす */
const handlerOf = (jobs: JobStore, history: RunHistory, post: () => void = () => undefined) => {
  const deps = fakeDeps();
  const slack = {
    postMessage: async (message: Parameters<NonNullable<typeof deps.slack>["postMessage"]>[0]) => {
      post();
      deps.posted.push(message);
      return { channel: message.channel, ts: "1" };
    },
  };
  const workflow = load("  - { id: s, type: slack.post, channel: C1, text: hi }");
  const handle = createJobHandler({
    store: { workflow: async () => workflow },
    run: createRunner({ ...deps, slack }, history),
    history,
    fetch,
    jobs,
  });
  return { handle, posted: deps.posted };
};

for (const [name, open] of Object.entries(STORES)) {
  describe(`Job の状態（${name}）`, () => {
    it("同時に来ても、取れるのは 1 つだけ。別の Job は並んで取れる", async () => {
      const { worker, records } = open();
      const claims = await Promise.all(Array.from({ length: 5 }, () => worker().claim(job)));
      assert.equal(claims.filter((claim) => claim.claimed).length, 1);
      assert.equal((await records.get("job-1"))?.record.deliveries, 5);
      assert.equal((await worker().claim({ ...job, id: "job-2" })).claimed, true);
    });

    it("終わった Job は、別の台に届き直しても動かさない", async (t) => {
      quiet(t);
      const { worker, history, records } = open();
      const first = handlerOf(worker(), history);
      const second = handlerOf(worker(), history);
      assert.equal((await first.handle(job))?.status, "succeeded");
      assert.equal(await second.handle(job), null);
      assert.deepEqual([first.posted.length, second.posted.length], [1, 0]);
      const record = (await records.get("job-1"))?.record;
      assert.equal(record?.state, "succeeded");
      // 終わったら、届いた入力は残さない（結果は履歴にある）
      assert.deepEqual([record?.trigger, record?.leaseUntil], [undefined, undefined]);
    });

    it("取ったあとに落ちたら、期限のあとで途中で切れたと残し、動かし直さない", async (t) => {
      quiet(t);
      const { worker, history, records, clock } = open();
      await worker().claim({ ...job, queuedAt: "2026-12-29T23:59:59Z" });
      clock.now += LEASE_MS - 1;
      await worker().sweep();
      assert.equal(await history.get("job-1"), undefined);
      clock.now += 2;
      await Promise.all([worker().sweep(), worker().sweep()]);
      const run = await history.get("job-1");
      assert.deepEqual(
        [run?.status, run?.cause, run?.trigger],
        ["failed", "interrupted", { text: "hi" }],
      );
      const record = (await records.get("job-1"))?.record;
      assert.deepEqual([record?.state, record?.queuedAt], ["interrupted", "2026-12-29T23:59:59Z"]);
      assert.deepEqual(await worker().claim(job), { claimed: false, state: "interrupted" });
    });

    it("見つけたあと閉じきれなくても、次に途中で切れたものとして閉じて知らせる", async (t) => {
      quiet(t);
      const { worker, history, records, clock } = open();
      await worker().claim(job);
      await worker().claim({ ...job, id: "job-2" });
      clock.now += LEASE_MS + 1;
      const now = () => clock.now;
      let failures = 0;
      const flaky: JobRecords = {
        ...records,
        replace: async (record, revision) => {
          if (record.id === "job-1") {
            failures += 1;
            throw new Error("down");
          }
          return records.replace(record, revision);
        },
      };
      await createJobStore({ records: flaky, history, now }).sweep();
      // 1 件閉じられなくても、残りは閉じる
      assert.equal(failures, 1);
      assert.equal((await records.get("job-2"))?.record.state, "interrupted");
      const error = t.mock.method(console, "error", () => undefined);
      await worker().sweep();
      const record = (await records.get("job-1"))?.record;
      assert.deepEqual([record?.state, record?.trigger], ["interrupted", { text: "hi" }]);
      assert.match(String(error.mock.calls[0]?.arguments[0]), /run\.interrupted/);
    });

    it("届いた回数を書けなくても、もう動かした Job は断る", async (t) => {
      quiet(t);
      const { worker, history, records } = open();
      await worker().claim(job);
      const full: JobRecords = {
        ...records,
        replace: async () => {
          throw new Error("disk full");
        },
      };
      const jobs = claimOrRun(createJobStore({ records: full, history }));
      assert.deepEqual(await jobs.claim(job), { claimed: false, state: "running" });
    });

    it("期限を延ばしているあいだは、切れたとみなさない", async () => {
      const { worker, records, clock } = open();
      const jobs = worker();
      const claim = await jobs.claim(job);
      assert.ok(claim.claimed);
      for (let minutes = 0; minutes < 10; minutes += 1) {
        clock.now += 60_000;
        assert.equal(await jobs.renew("job-1", claim.attempt), true);
        await worker().sweep();
      }
      assert.equal((await records.get("job-1"))?.record.state, "running");
    });

    it("投稿のあと、終わりを残す前に落ちたら、履歴の結果に合わせて閉じる", async (t) => {
      quiet(t);
      const { worker, history, records, clock } = open();
      await worker().claim(job);
      await history.add(result("job-1"));
      clock.now += LEASE_MS + 1;
      await worker().sweep();
      assert.equal((await records.get("job-1"))?.record.state, "succeeded");
      assert.equal((await history.get("job-1"))?.status, "succeeded");
    });

    it("別の試行からの書き込みは受けず、本人の遅れた結果は受ける", async (t) => {
      quiet(t);
      const { worker, records, clock } = open();
      const claim = await worker().claim(job);
      assert.ok(claim.claimed);
      assert.equal(await worker().finish("job-1", "other", "succeeded"), false);
      assert.equal(await worker().renew("job-1", "other"), false);
      clock.now += LEASE_MS + 1;
      await worker().sweep();
      // 切れたとみなしたあとは、期限を延ばして動いていることには戻せない
      assert.equal(await worker().renew("job-1", claim.attempt), false);
      assert.equal(await worker().finish("job-1", claim.attempt, "succeeded"), true);
      assert.equal(await worker().finish("job-1", claim.attempt, "failed"), false);
      assert.equal((await records.get("job-1"))?.record.state, "succeeded");
      assert.equal(await worker().finish("nope", claim.attempt, "failed"), false);
    });

    it("履歴を新しい順に返し、絞れ、残っている結果は addIfMissing で書き換えない", async () => {
      const { history, clock } = open();
      for (const id of ["a", "b", "c"]) {
        clock.now += 1000;
        await history.add({ ...result(id), workflowId: id === "b" ? "other" : "wf" });
      }
      const ids = async (workflowId?: string) => (await history.list(workflowId)).map((r) => r.id);
      assert.deepEqual(
        [await ids(), await ids("wf")],
        [
          ["c", "b", "a"],
          ["c", "a"],
        ],
      );
      await history.addIfMissing(result("a", "failed"));
      assert.equal((await history.get("a"))?.status, "succeeded");
      assert.equal(await history.get("nope"), undefined);
    });
  });
}

describe("SQLite の Job の記録", () => {
  it("前の版の表をそのまま使い、7 日たったら忘れる", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE job_claims (id TEXT PRIMARY KEY, claimed_at INTEGER NOT NULL)");
    db.prepare("INSERT INTO job_claims VALUES (?, ?)").run("job-1", START);
    const clock = { now: START };
    const open = () =>
      createJobStore({
        records: sqliteJobRecords(db, () => clock.now),
        history: new SqliteRunHistory(":memory:"),
        now: () => clock.now,
      });
    assert.deepEqual(await open().claim(job), { claimed: false, state: "succeeded" });
    // 前の版に戻したときの書き方でも書ける
    db.prepare("INSERT OR IGNORE INTO job_claims (id, claimed_at) VALUES (?, ?)").run("x", START);
    assert.equal((await open().claim({ ...job, id: "x" })).claimed, false);
    clock.now += 8 * DAY;
    assert.equal((await open().claim(job)).claimed, true);
    // 動いている最中（approval で何日も待つとき）のものは、古くても忘れない
    clock.now += 8 * DAY;
    await open().claim({ ...job, id: "other" });
    assert.equal((await open().claim(job)).claimed, false);
  });
});

describe("Firestore に届かないとき", () => {
  it("取れたか確かめられなければ、動かさずに投げる", async (t) => {
    quiet(t);
    const { worker, history, fake } = firestore();
    const { handle, posted } = handlerOf(worker(), history);
    for (const before of [
      () => Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }),
      () => Response.json({ error: { status: "PERMISSION_DENIED" } }, { status: 403 }),
      // データベースが無い
      () => Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 }),
      () => {
        throw new Error("network");
      },
    ]) {
      fake.hooks.before = before;
      await assert.rejects(handle(job), /Firestore/);
    }
    assert.deepEqual(posted, []);
    delete fake.hooks.before;
    // キューが送り直したら動く
    assert.equal((await handle(job))?.status, "succeeded");
  });

  it("書けたのに応答が届かなくても、取った本人だと分かる", async () => {
    const { worker, fake } = firestore();
    let lost = 0;
    fake.hooks.after = () => {
      lost += 1;
      if (lost === 1) {
        throw new Error("reset");
      }
    };
    assert.equal((await worker().claim(job)).claimed, true);
    assert.equal((await worker().claim(job)).claimed, false);
  });

  it("動かしたあとに記録できなくても、投げずに結果を返す（送り直させない）", async (t) => {
    quiet(t);
    const { worker, history, records, clock, fake } = firestore();
    const down = () => Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
    const { handle } = handlerOf(worker(), history, () => {
      fake.hooks.before = down;
    });
    assert.equal((await handle(job))?.status, "succeeded");
    delete fake.hooks.before;
    clock.now += LEASE_MS + 1;
    await worker().sweep();
    // 履歴にも残せていないので、結果は分からない
    assert.equal((await records.get("job-1"))?.record.state, "interrupted");
  });
});

describe("置き場所の選び方", () => {
  it("claimOrRun は、確かめられないときは動かす", async (t) => {
    quiet(t);
    const { worker } = STORES.SQLite?.() ?? firestore();
    const broken: JobStore = {
      ...worker(),
      claim: async () => {
        throw new Error("disk full");
      },
    };
    assert.equal((await claimOrRun(broken).claim(job)).claimed, true);
    const jobs = claimOrRun(worker());
    assert.equal((await jobs.claim(job)).claimed, true);
    assert.equal((await jobs.claim(job)).claimed, false);
  });

  it("RUNS_DB が firestore:// なら履歴と Job の状態の両方を共有し、形が違えば起動を止める", async () => {
    const { send, docs } = fakeFirestore();
    const env = {
      RUNS_DB: "firestore://projects/p/databases/(default)",
      FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    };
    const state = openRunState(env, send);
    assert.equal(state.shared, true);
    await state.jobs.claim(job);
    await state.history.add(result("job-1"));
    const root = "projects/p/databases/(default)/documents";
    assert.deepEqual([...docs.keys()], [`${root}/tasuki_jobs/job-1`, `${root}/tasuki_runs/job-1`]);
    for (const RUNS_DB of ["firestore://p", "firestore:projects/p/databases/d"]) {
      assert.throws(() => openRunState({ RUNS_DB }, send), /firestore:\/\/projects/);
    }
  });

  it("Cloud Run で共有していなければ、起動のときに知らせる", (t) => {
    const warn = t.mock.method(console, "warn", () => undefined);
    assert.equal(openRunState({ RUNS_DB: "memory" }).shared, false);
    assert.equal(warn.mock.callCount(), 0);
    openRunState({ RUNS_DB: "memory", K_SERVICE: "worker" });
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /state\.not_shared/);
  });
});
