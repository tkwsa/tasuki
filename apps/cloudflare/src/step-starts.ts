import { logEvent } from "@tasuki/core/log.ts";
import type { D1 } from "./platform.ts";

// Workflows が instance を残すのは最長 30 日。それより長く覚える
const KEEP_MS = 40 * 24 * 60 * 60 * 1000;
// 一時的に書けないだけなら動かせるよう、間を空けてやり直す
const RETRY_DELAYS_MS = [200, 1000];

const CREATE =
  "CREATE TABLE IF NOT EXISTS step_starts (run_id TEXT NOT NULL, name TEXT NOT NULL, token TEXT NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY (run_id, name))";
const CREATE_INDEX = "CREATE INDEX IF NOT EXISTS step_starts_by_time ON step_starts (started_at)";
const INSERT =
  "INSERT OR IGNORE INTO step_starts (run_id, name, token, started_at) VALUES (?, ?, ?, ?)";
const SELECT =
  "SELECT json_object('token', token, 'startedAt', started_at) AS result FROM step_starts WHERE run_id = ? AND name = ?";

/** 実行そのものを動かし始めた印。動かし方や定義が変わっても同じ名前を使い、同じ id の実行を二度始めない */
export const RUN = "run";
/** ステップの印。ほかの印と重ならない名前にする */
export function stepMark(id: string): string {
  return `step:${id}`;
}

export type Mark = { first: boolean; startedAt: string };
export type StepStarts = {
  /**
   * 動かし始める印を付ける。前に別の token で付いていれば first が false（前に動かし始めている）。
   * 同じ token なら何度呼んでも同じ答えになる。書けなければ投げる
   */
  mark: (name: string, token?: string) => Promise<Mark>;
};

async function createTable(db: D1): Promise<void> {
  await db.batch([db.prepare(CREATE), db.prepare(CREATE_INDEX)]);
}

/** 外を呼び始めた印を D1 に残す。結果より先に残すので、結果が無くても始めたことが分かる */
export function stepStarts(db: D1, runId: string): StepStarts {
  async function insert(name: string, token: string): Promise<Mark> {
    await createTable(db);
    await db.prepare(INSERT).bind(runId, name, token, Date.now()).all();
    const { results } = await db.prepare(SELECT).bind(runId, name).all();
    const saved = JSON.parse(results[0]?.result ?? "null") as {
      token: string;
      startedAt: number;
    } | null;
    if (saved === null) {
      throw new Error("付けた印を読めない");
    }
    return { first: saved.token === token, startedAt: new Date(saved.startedAt).toISOString() };
  }
  return {
    async mark(name, token = crypto.randomUUID()) {
      for (const delay of RETRY_DELAYS_MS) {
        try {
          return await insert(name, token);
        } catch {
          await new Promise(function (resolve) {
            setTimeout(resolve, delay);
          });
        }
      }
      return insert(name, token);
    },
  };
}

/** 古い印を消す（1 日に 1 回でよい）。消せなくても実行には関わらないので、投げない */
export async function trimStarts(db: D1): Promise<void> {
  try {
    await createTable(db);
    const old = db.prepare("DELETE FROM step_starts WHERE started_at < ?");
    await old.bind(Date.now() - KEEP_MS).all();
  } catch (error) {
    logEvent("warn", "job.state_failed", { error: (error as Error).message });
  }
}
