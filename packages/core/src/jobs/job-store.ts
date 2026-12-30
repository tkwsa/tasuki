import type { RunResult } from "../workflow/engine.ts";
import type { Job } from "./job.ts";

/**
 * Job の状態。実行の結果（RunResult）とは別に持つ。積んだだけの Job はキューが持つので、ここには無い。
 * interrupted は、動かし始めたあと終わりが届かなかったもの。外への投稿などが済んだかどうかは分からない
 */
export type JobState = "running" | "succeeded" | "failed" | "interrupted";

/** 1 つの Job の記録。id は実行（RunResult）の id と同じ */
export type JobRecord = {
  id: string;
  workflowId: string;
  /** 積んだときに見た定義の版 */
  version?: string;
  source: Job["source"];
  state: JobState;
  /** 動かしている試行。これが違う書き込みは受け付けない */
  attempt: string;
  /** 届いた回数。2 以上なら、同じ Job がもう一度届いて断っている */
  deliveries: number;
  queuedAt?: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  /** 動いているあいだだけある期限（ミリ秒）。延ばされずに過ぎたら、途中で切れたとみなす */
  leaseUntil?: number;
  /** 動いているあいだと途中で切れたときだけ残す、届いた入力（調べるため） */
  trigger?: Job["trigger"];
};

/** revision は書き換えるたびに変わる印。読んだあとに変わっていたら書かないために使う */
export type StoredJob = { record: JobRecord; revision: string };

/** 記録の置き場所。確かめられないときは、どれも投げる */
export type JobRecords = {
  /** 無ければ作って true。もうあれば何もせず false（同時に来ても true になるのは 1 つだけ） */
  create: (record: JobRecord) => Promise<boolean>;
  get: (id: string) => Promise<StoredJob | undefined>;
  /** 読んだときのままなら書き換えて true */
  replace: (record: JobRecord, revision: string) => Promise<boolean>;
  /** 期限が now を過ぎた、動いているはずの記録 */
  expired: (now: number) => Promise<StoredJob[]>;
};

export type Claim = { claimed: true; attempt: string } | { claimed: false; state: JobState };

/** 同じ Job を 1 回だけ動かし、途中で切れたものを見つけるための仕組み */
export type JobStore = {
  /** 動かす前に呼ぶ。取れるのは 1 回だけで、途中で切れた Job も取り直せない（投稿などが重なるため） */
  claim: (job: Job) => Promise<Claim>;
  /** 動いているあいだ、期限を延ばす */
  renew: (id: string, attempt: string) => Promise<boolean>;
  /** 終わったことを残す。取った試行でなければ何もせず false */
  finish: (id: string, attempt: string, status: RunResult["status"]) => Promise<boolean>;
  /** 期限が過ぎた Job を、途中で切れたものとして履歴に残す */
  sweep: () => Promise<void>;
};
