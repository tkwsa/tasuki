import { enqueueScheduled } from "@tasuki/core/jobs/enqueue-scheduled.ts";
import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { jobId } from "@tasuki/core/jobs/job-id.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { scheduleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { Cron } from "croner";

export type ScheduledJob = { workflowId: string; nextRun: Date | null };

/** 動いた時刻から、予定の時刻を起こす（起動は少し遅れる）。秒まで書ける cron（6 項目以上）は秒、それ以外は分で切る */
function scheduledKey(cron: string, now: Date): string {
  const unit = cron.trim().split(/\s+/).length > 5 ? 1000 : 60_000;
  return new Date(Math.floor(now.getTime() / unit) * unit).toISOString();
}

/** schedule トリガーのワークフローを、cron の時刻にキューへ積む */
export class Scheduler {
  readonly #queue: JobQueue;
  #jobs: { workflowId: string; job: Cron }[] = [];

  constructor(queue: JobQueue) {
    this.#queue = queue;
  }

  /** いまの定義で登録し直す。定義を保存したときに呼ぶ */
  reload(workflows: Workflow[]): void {
    this.stop();
    const queue = this.#queue;
    for (const workflow of workflows) {
      const { trigger } = workflow;
      if (trigger.type !== "schedule") {
        continue;
      }
      const job = new Cron(
        trigger.cron,
        { timezone: trigger.timezone, protect: true },
        async function () {
          const now = new Date();
          try {
            // 登録したあとにファイルが直接書き換えられていても今の定義で動かすので、版は付けない
            await enqueueScheduled(queue, {
              id: await jobId("schedule", scheduledKey(trigger.cron, now), workflow.id),
              workflowId: workflow.id,
              trigger: scheduleInput(trigger, now),
              source: "schedule",
            });
          } catch {
            // 積めなかった理由は loggedQueue がログに残す。投げると次の回が動かなくなりうるので、ここで止める
          }
        },
      );
      this.#jobs.push({ workflowId: workflow.id, job });
    }
  }

  /** 登録中のジョブと次回実行時刻 */
  jobs(): ScheduledJob[] {
    return this.#jobs.map(function ({ workflowId, job }) {
      return { workflowId, nextRun: job.nextRun() };
    });
  }

  stop(): void {
    for (const { job } of this.#jobs) {
      job.stop();
    }
    this.#jobs = [];
  }
}

/** 保存されている定義で登録し、定義を保存するたびに登録し直す */
export async function scheduleFromStore(scheduler: Scheduler, store: WorkflowStore): Promise<void> {
  scheduler.reload(await store.workflows());
  store.onChange(async function () {
    return scheduler.reload(await store.workflows());
  });
}
