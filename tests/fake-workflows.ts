import type { WorkflowStep } from "cloudflare:workers";
import { DatabaseSync } from "node:sqlite";
import type { D1, D1Statement, JobsBinding } from "../apps/cloudflare/src/platform.ts";

/** D1 と同じ口を node:sqlite で用意する */
export const fakeD1 = (): D1 => {
  const db = new DatabaseSync(":memory:");
  const statement = (sql: string, values: (string | number)[]): D1Statement => ({
    bind: (...bound) => statement(sql, bound),
    all: async () => ({
      results: db.prepare(sql).all(...values) as unknown as { result: string }[],
    }),
  });
  return {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => Promise.all(statements.map((item) => item.all())),
  };
};

/** 起こした instance を覚えない Workflows の口 */
export const fakeBinding: JobsBinding = {
  create: async () => undefined,
  get: async () => {
    throw new Error("instance.not_found");
  },
};

type CrashPoint = "before" | "during" | "after";

/**
 * Workflows の instance を真似る。落ちると run を最初から呼び直し、終わった step は残した値を返す。
 * 動いている途中で落ちた step は、もう一度呼ぶ（呼ばないとは公式に書かれていないので、悪い方に倒す）。
 * crashes は step の名前ごとの落ちる場所: 呼ぶ前 / 済んだが結果を残す前 / 残したあと。1 回ずつ落ちる
 */
export const fakeInstance = (crashes: Record<string, CrashPoint> = {}) => {
  const saved = new Map<string, string>();
  const wakeAt = new Map<string, number>();
  const sleeps: number[] = [];
  const events: { type: string; payload: object }[] = [];
  const received = new Map<string, object>();
  const clock = { now: 0 };
  const left = new Map(Object.entries(crashes));
  let restarts = 0;
  const run = async (body: (step: WorkflowStep) => Promise<void>): Promise<void> => {
    let crash: () => void = () => undefined;
    const crashed = new Promise<"crashed">((resolve) => {
      crash = () => resolve("crashed");
    });
    // 落ちたあとの処理は進まない（投げると、動いているコードが捕まえて続けてしまう）
    const dieAt = async (name: string, point: CrashPoint) => {
      if (left.get(name) === point) {
        left.delete(name);
        crash();
        await new Promise(() => undefined);
      }
    };
    const step: WorkflowStep = {
      do: async (name, _config, callback) => {
        const done = saved.get(name);
        if (done !== undefined) {
          return done;
        }
        await dieAt(name, "before");
        const value = await callback();
        await dieAt(name, "during");
        saved.set(name, value);
        await dieAt(name, "after");
        return value;
      },
      sleep: async (name, ms) => {
        const until = wakeAt.get(name) ?? clock.now + ms;
        wakeAt.set(name, until);
        await dieAt(name, "during");
        sleeps.push(Math.max(0, until - clock.now));
        clock.now = Math.max(clock.now, until);
      },
      // 届いていなければ、期限まで時計を進めて投げる
      waitForEvent: async <T>(name: string, options: { type: string; timeout: number }) => {
        await dieAt(name, "before");
        const index = events.findIndex(({ type }) => type === options.type);
        const payload = received.get(name) ?? events.splice(index, index < 0 ? 0 : 1)[0]?.payload;
        if (payload === undefined) {
          clock.now += options.timeout;
          throw new Error(`Execution timed out after ${options.timeout}ms`);
        }
        received.set(name, payload);
        await dieAt(name, "after");
        return { payload: payload as T };
      },
    };
    if ((await Promise.race([body(step).then(() => "done"), crashed])) === "crashed") {
      restarts += 1;
      await run(body);
    }
  };
  return { run, saved, sleeps, clock, events, restarts: () => restarts };
};
