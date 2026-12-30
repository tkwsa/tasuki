import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { dueJobs } from "../apps/cloudflare/src/schedule.ts";
import { staticStore } from "../apps/cloudflare/src/static-store.ts";
import {
  type Current,
  fitsCurrent,
  isOtherVersion,
  openedRun,
} from "../apps/studio/src/web/run-fit.ts";
import { createJobHandler } from "../packages/core/src/jobs/handle-job.ts";
import { type Job, parseJob } from "../packages/core/src/jobs/job.ts";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { MemoryRunHistory } from "../packages/core/src/workflow/history.ts";
import { createRunner } from "../packages/core/src/workflow/runner.ts";
import { WorkflowStore } from "../packages/core/src/workflow/store.ts";
import { memoryFiles } from "../packages/core/src/workflow/store-files.ts";
import { definitionVersion } from "../packages/core/src/workflow/version.ts";
import { fakeDeps } from "./helpers.ts";

const yaml = (id: string, step: string, trigger = `{ type: command, command: /${id} }`) =>
  `id: ${id}\nname: ${id}\ntrigger: ${trigger}\nsteps:\n  - ${step}\n`;
const text = (value: string) => `{ id: s, type: template, text: ${value} }`;
const V1 = yaml("wf", text("v1"));
const V2 = yaml("wf", text("v2"));

/** 今の定義を sources として、積まれた Job を動かす */
const setup = (sources: Record<string, string>, runOtherVersion = false) => {
  const store = new WorkflowStore(memoryFiles(sources));
  const history = new MemoryRunHistory();
  const deps = { ...fakeDeps(), workflows: (id: string) => store.workflow(id) };
  const run = createRunner(deps, history);
  return { history, handle: createJobHandler({ store, run, history, fetch, runOtherVersion }) };
};

const jobFor = async (source?: string): Promise<Job> => ({
  id: "job-1",
  workflowId: "wf",
  trigger: {},
  source: "slack",
  ...(source === undefined ? {} : { version: await definitionVersion(source) }),
});

const quiet = (t: { mock: { method: typeof import("node:test").mock.method } }) => {
  for (const level of ["info", "warn", "error"] as const) {
    t.mock.method(console, level, () => undefined);
  }
};

describe("定義の版", () => {
  it("git hash-object と同じ値で、改行コードには左右されない", async () => {
    const source = "id: あ\nname: x\n";
    const git = execFileSync("git", ["hash-object", "--stdin"], {
      input: source,
      encoding: "utf8",
    });
    assert.equal(await definitionVersion(source), git.trim());
    assert.equal(await definitionVersion(source.replaceAll("\n", "\r\n")), git.trim());
    assert.notEqual(await definitionVersion(`${source} `), git.trim());
  });

  it("保存されている定義にも、同梱した定義にも同じ版が付く", async () => {
    const version = await definitionVersion(V1);
    const saved = await new WorkflowStore(memoryFiles({ wf: V1 })).workflow("wf");
    assert.equal(saved?.version, version);
    const bundled = staticStore({ wf: V1 });
    assert.equal((await bundled.workflow("wf"))?.version, version);
    assert.equal((await bundled.workflows())[0]?.version, version);
  });

  it("Job の版は 16 進 40 桁だけを受け、無くてもよい", async () => {
    const job = await jobFor(V1);
    assert.deepEqual(parseJob(job), job);
    assert.equal(parseJob({ ...job, version: "main" }), null);
    assert.equal(parseJob(await jobFor())?.version, undefined);
  });

  it("定期実行の Job に、積んだときの版を入れる", async () => {
    const source = yaml("wf", text("x"), '{ type: schedule, cron: "* * * * *", channel: C1 }');
    const [job] = await dueJobs(await staticStore({ wf: source }).workflows(), Date.now());
    assert.equal(job?.version, await definitionVersion(source));
  });
});

describe("積んだあとの定義の変更", () => {
  it("同じ版なら動かし、その版を残す", async (t) => {
    quiet(t);
    const { handle, history } = setup({ wf: V1 });
    await handle(await jobFor(V1));
    const [run] = await history.list();
    assert.deepEqual(
      [run?.status, run?.workflowVersion],
      ["succeeded", await definitionVersion(V1)],
    );
  });

  it("別の版なら動かさず、積んだときの版と理由を残す", async (t) => {
    quiet(t);
    const { handle, history } = setup({ wf: V2 });
    await handle(await jobFor(V1));
    const [run] = await history.list();
    assert.deepEqual(
      [run?.status, run?.cause, run?.workflowVersion, run?.steps],
      ["failed", "version-mismatch", await definitionVersion(V1), []],
    );
    const [v1, v2] = await Promise.all([definitionVersion(V1), definitionVersion(V2)]);
    assert.ok(run?.error?.message.includes(`${v1.slice(0, 7)} → ${v2.slice(0, 7)}`));
  });

  it("runOtherVersion なら今の定義で動かし、動かした版を残す", async (t) => {
    quiet(t);
    const { handle, history } = setup({ wf: V2 }, true);
    await handle(await jobFor(V1));
    const [run] = await history.list();
    assert.deepEqual(
      [run?.status, run?.workflowVersion],
      ["succeeded", await definitionVersion(V2)],
    );
  });

  it("版の無い Job は、今の定義で動かす", async (t) => {
    quiet(t);
    const { handle, history } = setup({ wf: V2 });
    await handle(await jobFor());
    const [run] = await history.list();
    assert.deepEqual(
      [run?.status, run?.workflowVersion],
      ["succeeded", await definitionVersion(V2)],
    );
  });

  it("呼んだ先の版は、成功でも失敗でもそのステップに残す", async (t) => {
    quiet(t);
    const parent = yaml("wf", "{ id: call, type: workflow, workflow: child }");
    for (const step of [text("x"), "{ id: s, type: fail, message: no }"]) {
      const child = yaml("child", step);
      const { handle, history } = setup({ wf: parent, child });
      await handle(await jobFor(parent));
      const [run] = await history.list();
      assert.equal(run?.steps[0]?.workflowVersion, await definitionVersion(child));
    }
  });
});

describe("画面で見る実行の版", () => {
  it("両方の版が分かっていて違うときだけ、別の版とみなす", () => {
    const run = { workflowVersion: "a" } as RunResult;
    assert.equal(isOtherVersion(run, "b"), true);
    assert.equal(isOtherVersion(run, "a"), false);
    assert.equal(isOtherVersion(run, undefined), false);
    assert.equal(isOtherVersion({} as RunResult, "b"), false);
  });

  const run = { workflowVersion: "v1" } as RunResult;
  const saved: Current = {
    source: "one",
    saved: "one",
    savedVersion: "v1",
    draftVersion: undefined,
  };
  const editing: Current = { ...saved, source: "two" };

  it("この画面で試した実行は、始めた時点の定義と同じあいだだけ重ねる", () => {
    const tested = { run, source: "two" };
    assert.equal(fitsCurrent(tested, editing), true);
    assert.equal(fitsCurrent(tested, { ...editing, source: "three" }), false);
    // 保存しても、書き換えずに保存したのでなければ重ねない
    assert.equal(fitsCurrent(tested, { ...editing, saved: "two", savedVersion: "v2" }), true);
    assert.equal(fitsCurrent(tested, { ...saved, source: "three", saved: "three" }), false);
  });

  it("履歴の実行は、保存した定義とも編集中の定義とも版で比べる", () => {
    assert.equal(fitsCurrent({ run }, saved), true);
    assert.equal(fitsCurrent({ run }, { ...saved, savedVersion: "v2" }), false);
    // 書き換えたら、編集中の版が同じと分かるまで重ねない
    assert.equal(fitsCurrent({ run }, editing), false);
    assert.equal(fitsCurrent({ run }, { ...editing, draftVersion: "v2" }), false);
    assert.equal(fitsCurrent({ run }, { ...editing, draftVersion: "v1" }), true);
  });

  it("版を残していない実行は、書き換えるまでは重ねる", () => {
    const old = openedRun({} as RunResult, "one");
    assert.equal(fitsCurrent(old, saved), true);
    assert.equal(fitsCurrent(old, editing), false);
    // 書き換えたまま保存しても、開いたときの定義の結果のまま
    assert.equal(fitsCurrent(old, { ...editing, saved: "two", savedVersion: "v2" }), false);
    assert.deepEqual(openedRun(run, "one"), { run });
  });

  it("保存されている定義の版が分からなければ、計算した版で比べる", () => {
    const unknown = { ...saved, savedVersion: undefined };
    assert.equal(fitsCurrent({ run }, unknown), true);
    assert.equal(fitsCurrent({ run }, { ...unknown, draftVersion: "v2" }), false);
  });
});
