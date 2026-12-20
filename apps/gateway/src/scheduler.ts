import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { scheduleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { Cron } from "croner";

export type ScheduledJob = { workflowId: string; nextRun: Date | null };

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
          await queue
            .enqueue({
              workflowId: workflow.id,
              trigger: scheduleInput(trigger),
              source: "schedule",
            })
            .catch(function report(error: unknown) {
              console.error(`[schedule] ${workflow.id} を積めなかった:`, error);
            });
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
