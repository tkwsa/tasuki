import type { RunResult } from "./engine.ts";

/** 実行結果の置き場所。保存先を差し替えられるよう、どれも非同期にする */
export type RunHistory = {
  /** 同じ id があれば書き換える */
  add: (run: RunResult) => Promise<void>;
  /** 同じ id がもうあれば何もしない */
  addIfMissing: (run: RunResult) => Promise<void>;
  /** 新しい順 */
  list: (workflowId?: string) => Promise<RunResult[]>;
  get: (runId: string) => Promise<RunResult | undefined>;
};

/** 一覧で返す件数 */
export const LIST_LIMIT = 50;

/** 残した行を読む。壊れた行は読み飛ばす（1 件のせいで一覧が全部出なくならないように） */
export function parseRow(value: unknown): RunResult | undefined {
  try {
    return JSON.parse(String(value)) as RunResult;
  } catch {
    return undefined;
  }
}

/** 直近の実行結果をメモリに持つ（デモとテスト）。プロセスを止めると消える */
export class MemoryRunHistory implements RunHistory {
  readonly #limit: number;
  #runs: RunResult[] = [];

  constructor(limit = LIST_LIMIT) {
    this.#limit = limit;
  }

  async add(run: RunResult): Promise<void> {
    const others = this.#runs.filter(function (other) {
      return other.id !== run.id;
    });
    this.#runs = [run, ...others].slice(0, this.#limit);
  }

  async addIfMissing(run: RunResult): Promise<void> {
    if ((await this.get(run.id)) === undefined) {
      await this.add(run);
    }
  }

  async list(workflowId?: string): Promise<RunResult[]> {
    return workflowId === undefined
      ? this.#runs
      : this.#runs.filter(function (run) {
          return run.workflowId === workflowId;
        });
  }

  async get(runId: string): Promise<RunResult | undefined> {
    return this.#runs.find(function (run) {
      return run.id === runId;
    });
  }
}
