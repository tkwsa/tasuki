import type { JobRecord, JobRecords, StoredJob } from "@tasuki/core/jobs/job-store.ts";
import { logEvent } from "@tasuki/core/log.ts";
import type { Firestore } from "./firestore.ts";
import type { Document, Fields } from "./firestore-values.ts";

const COLLECTION = "tasuki_jobs";
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Job を覚えておく長さ（expireAt に TTL ポリシーを付けたとき）。Cloud Tasks にタスクが残れる 31 日より長くして、
 * どれだけ遅れて届き直しても見分ける
 */
const KEEP_MS = 40 * DAY_MS;
const SWEEP_LIMIT = 50;

/** 中身は record の JSON。ほかの項目は、探すためと、Firestore の画面で見るため */
function toFields(record: JobRecord): Fields {
  const { workflowId, state, leaseUntil, startedAt } = record;
  return {
    workflowId,
    state,
    record: JSON.stringify(record),
    expireAt: new Date(Date.parse(startedAt) + KEEP_MS),
    ...(leaseUntil === undefined ? {} : { leaseUntil: new Date(leaseUntil) }),
  };
}

function toStored({ fields, updateTime }: Document): StoredJob {
  return { record: JSON.parse(fields.record ?? "") as JobRecord, revision: updateTime };
}

function pathOf(id: string): string {
  return `${COLLECTION}/${encodeURIComponent(id)}`;
}

/** Job の記録を Firestore に残す。どの Worker からも同じ記録を見るので、台が違っても 1 つだけが作れる */
export function firestoreJobRecords(db: Firestore): JobRecords {
  return {
    create(record) {
      return db.write(pathOf(record.id), toFields(record), "absent");
    },
    async get(id) {
      const document = await db.get(pathOf(id));
      return document === undefined ? undefined : toStored(document);
    },
    replace(record, revision) {
      return db.write(pathOf(record.id), toFields(record), { updateTime: revision });
    },
    async expired(now) {
      const where = { field: "leaseUntil", op: "LESS_THAN", value: new Date(now) } as const;
      const documents = await db.query(COLLECTION, { where, limit: SWEEP_LIMIT });
      return documents.flatMap(function read(document) {
        try {
          return [toStored(document)];
        } catch (error) {
          // 読めない 1 件のせいで、ほかの Job を閉じられなくならないように
          logEvent("error", "job.sweep_failed", { error: (error as Error).message });
          return [];
        }
      });
    },
  };
}
