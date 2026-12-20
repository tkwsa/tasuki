import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { RunResult } from "../packages/core/src/workflow/engine.ts";
import { SqliteRunHistory } from "../packages/core/src/workflow/history-sqlite.ts";

const run = (id: string, workflowId = "wf"): RunResult =>
  ({
    id,
    workflowId,
    status: "succeeded",
    steps: [{ id: "s", status: "succeeded" }],
  }) as unknown as RunResult;

describe("SqliteRunHistory", () => {
  it("新しい順に返し、ワークフローで絞れ、id で引ける", async () => {
    const history = new SqliteRunHistory(":memory:");
    await history.add(run("a"));
    await history.add(run("b", "other"));
    await history.add(run("c"));
    assert.deepEqual(
      (await history.list()).map((r) => r.id),
      ["c", "b", "a"],
    );
    assert.deepEqual(
      (await history.list("wf")).map((r) => r.id),
      ["c", "a"],
    );
    assert.deepEqual(await history.get("b"), run("b", "other"));
    assert.equal(await history.get("nope"), undefined);
  });

  it("ファイルに残るので、開き直しても読める", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "tasuki-history-")), "nested", "runs.sqlite");
    const first = new SqliteRunHistory(path);
    await first.add(run("a"));
    first.close();
    const second = new SqliteRunHistory(path);
    assert.deepEqual(
      (await second.list()).map((r) => r.id),
      ["a"],
    );
    second.close();
  });

  it("残す件数を超えたら古いものから消す", async () => {
    const history = new SqliteRunHistory(":memory:", 2);
    for (const id of ["a", "b", "c"]) {
      await history.add(run(id));
    }
    assert.deepEqual(
      (await history.list()).map((r) => r.id),
      ["c", "b"],
    );
    assert.equal(await history.get("a"), undefined);
  });
});
