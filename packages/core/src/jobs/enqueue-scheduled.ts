import type { EnqueueResult, Job, JobQueue } from "./job.ts";

/** 定期実行を積む。同じ予定はもう起きないので、積めなければ 1 回だけやり直す（同じ id なので重ならない） */
export function enqueueScheduled(queue: JobQueue, job: Job): Promise<EnqueueResult> {
  return queue.enqueue(job).catch(function retry() {
    return queue.enqueue(job);
  });
}
