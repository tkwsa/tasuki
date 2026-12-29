import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Scheduler } from "../apps/gateway/src/scheduler.ts";
import type { Job } from "../packages/core/src/jobs/job.ts";
import type { Workflow } from "../packages/core/src/workflow/schema.ts";

const step = { id: "s", type: "template", text: "x" } as const;
const workflows: Workflow[] = [
  {
    id: "daily",
    name: "daily",
    trigger: { type: "schedule", cron: "0 9 * * *", timezone: "Asia/Tokyo", channel: "C1" },
    steps: [step],
  },
  { id: "cmd", name: "cmd", trigger: { type: "command", command: "/a" }, steps: [step] },
];

describe("Scheduler", () => {
  it("schedule トリガーだけを登録し、登録し直せる", () => {
    const scheduler = new Scheduler({ enqueue: async () => "queued" });
    scheduler.reload(workflows);
    const jobs = scheduler.jobs();
    assert.deepEqual(
      jobs.map((job) => job.workflowId),
      ["daily"],
    );
    assert.ok(jobs[0]?.nextRun instanceof Date);

    scheduler.reload(workflows);
    assert.equal(scheduler.jobs().length, 1);

    scheduler.stop();
    assert.deepEqual(scheduler.jobs(), []);
  });

  it("同じ予定の時刻なら、別のプロセスでも同じ id の Job にする", async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse("2026-12-30T00:00:00Z") });
    const ids: string[] = [];
    const queue = {
      enqueue: async (job: Job) => {
        ids.push(job.id);
        return "queued" as const;
      },
    };
    const every: Workflow = {
      id: "every",
      name: "every",
      trigger: { type: "schedule", cron: "* * * * *", timezone: "UTC", channel: "C1" },
      steps: [step],
    };
    const schedulers = [new Scheduler(queue), new Scheduler(queue)];
    for (const scheduler of schedulers) {
      scheduler.reload([every]);
    }
    for (let minute = 0; minute < 2; minute += 1) {
      t.mock.timers.tick(60_000);
      // 前の回が終わらないと次は動かない（protect）
      do {
        await new Promise((resolve) => setImmediate(resolve));
      } while (ids.length < (minute + 1) * 2);
    }
    for (const scheduler of schedulers) {
      scheduler.stop();
    }
    assert.equal(ids.length, 4);
    assert.equal(new Set(ids).size, 2);
  });
});
