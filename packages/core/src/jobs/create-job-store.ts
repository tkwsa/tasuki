import type { RunHistory } from "../workflow/history.ts";
import type { Job } from "./job.ts";
import type { Claim, JobRecord, JobRecords, JobStore } from "./job-store.ts";
import { sweepExpired } from "./sweep-jobs.ts";

/** 延ばされなければ、この時間で途中で切れたとみなす。延ばすのは RENEW_MS ごとなので、2 回続けて失敗しても切れない */
export const LEASE_MS = 3 * 60 * 1000;

// ほかの書き込みとぶつかったときに読み直す回数
const MAX_TRIES = 5;

type Options = {
  records: JobRecords;
  history: Pick<RunHistory, "get" | "addIfMissing">;
  now?: () => number;
};

/** 記録の置き場所（SQLite・Firestore）の上に、どこでも同じ決まりの JobStore を作る */
export function createJobStore({ records, history, now = Date.now }: Options): JobStore {
  /** change が返した記録に書き換える。undefined を返したら書かずに false */
  async function update(
    id: string,
    change: (record: JobRecord) => JobRecord | undefined,
  ): Promise<boolean> {
    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
      const stored = await records.get(id);
      const next = stored === undefined ? undefined : change(stored.record);
      if (stored === undefined || next === undefined) {
        return false;
      }
      const updatedAt = new Date(now()).toISOString();
      if (await records.replace({ ...next, updatedAt }, stored.revision)) {
        return true;
      }
    }
    throw new Error(`Job の記録（${id}）への書き込みがぶつかり続けた`);
  }

  async function claim(job: Job): Promise<Claim> {
    const attempt = crypto.randomUUID();
    const at = new Date(now()).toISOString();
    const { id, workflowId, version, queuedAt, source, trigger } = job;
    const record: JobRecord = {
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
      leaseUntil: now() + LEASE_MS,
      trigger,
    };
    if (await records.create(record)) {
      return { claimed: true, attempt };
    }
    const found = (await records.get(id))?.record;
    if (found === undefined) {
      throw new Error(`Job の記録（${id}）を読めない`);
    }
    // 作れたのに応答が届かず、置き場所の側がもう一度作ろうとした
    if (found.attempt === attempt) {
      return { claimed: true, attempt };
    }
    await update(id, function count(current) {
      return { ...current, deliveries: current.deliveries + 1 };
    });
    return { claimed: false, state: found.state };
  }

  return {
    claim,
    renew(id, attempt) {
      return update(id, function extend(record) {
        return record.attempt === attempt && record.state === "running"
          ? { ...record, leaseUntil: now() + LEASE_MS }
          : undefined;
      });
    },
    finish(id, attempt, status) {
      return update(id, function end(record) {
        // 切れたとみなしたあとでも、動かしていた本人の結果なら本当の結果なので受け取る
        const open = record.state === "running" || record.state === "interrupted";
        if (record.attempt !== attempt || !open) {
          return undefined;
        }
        const { leaseUntil: _lease, trigger: _trigger, ...rest } = record;
        return { ...rest, state: status, finishedAt: new Date(now()).toISOString() };
      });
    },
    sweep() {
      return sweepExpired(records, history, now());
    },
  };
}
