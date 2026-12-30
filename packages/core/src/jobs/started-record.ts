import type { Job } from "./job.ts";
import type { JobRecord } from "./job-store.ts";

/** 動かし始める Job の記録 */
export function startedRecord(
  { id, workflowId, version, queuedAt, source, trigger }: Job,
  attempt: string,
  now: number,
  leaseMs: number,
): JobRecord {
  const at = new Date(now).toISOString();
  return {
    id,
    workflowId,
    ...(version === undefined ? {} : { version }),
    ...(queuedAt === undefined ? {} : { queuedAt }),
    source,
    state: "running",
    attempt,
    deliveries: 1,
    startedAt: at,
    updatedAt: at,
    leaseUntil: now + leaseMs,
    trigger,
  };
}
