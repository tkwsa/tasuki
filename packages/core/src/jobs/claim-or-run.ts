import { logEvent } from "../log.ts";
import type { JobStore } from "./job-store.ts";

/**
 * 確かめられないとき（ディスクが一杯など）は、ログに残して動かす。応答を返し終えた Job は届き直さないので、
 * 止めると失われる。キューが送り直してくれるところと、ほかのプロセスと共有する置き場所では使わない
 */
export function claimOrRun(jobs: JobStore): JobStore {
  return {
    ...jobs,
    claim(job) {
      return jobs.claim(job).catch(function report(error: unknown) {
        logEvent("error", "job.claim_failed", { jobId: job.id, error: (error as Error).message });
        // 記録が無いので、終わりを残そうとしても何も書かれない
        return { claimed: true, attempt: "" } as const;
      });
    },
  };
}
