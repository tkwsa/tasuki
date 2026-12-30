import { logEvent } from "../log.ts";
import {
  dryRunApprovals,
  dryRunSlack,
  dryRunSleep,
  type EngineDeps,
  type RunOptions,
  type RunResult,
  runWorkflow,
} from "./engine.ts";
import type { RunHistory } from "./history.ts";
import { recordRun } from "./run-record.ts";
import type { JsonObject, Workflow } from "./schema.ts";

export type Runner = (
  workflow: Workflow,
  trigger: JsonObject,
  options: RunOptions,
) => Promise<RunResult>;

/**
 * 動いている処理（ワークフローの実行や Job）を数え、停止するときに終わるのを待てるようにする。
 * drain は、すべて終わるか timeoutMs が過ぎたら返る
 */
export function trackInFlight<Args extends unknown[], Result>(
  run: (...args: Args) => Promise<Result>,
): {
  run: (...args: Args) => Promise<Result>;
  drain: (timeoutMs: number) => Promise<void>;
} {
  const running = new Set<Promise<Result>>();
  return {
    run(...args) {
      const promise = run(...args);
      running.add(promise);
      function forget() {
        return running.delete(promise);
      }
      promise.then(forget, forget);
      return promise;
    },
    async drain(timeoutMs) {
      if (running.size === 0) {
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>(function (done) {
        timer = setTimeout(done, timeoutMs);
      });
      await Promise.race([
        Promise.allSettled([...running]).then(function () {
          return undefined;
        }),
        timeout,
      ]);
      clearTimeout(timer);
    },
  };
}

/**
 * 実行して履歴に残し、結果をログに出す。
 * テスト実行では Slack と wait、GET 以外の http を dry-run に差し替える（GET の http と llm は実際にリクエストする）。
 * simulate のテスト実行では、http と llm も外に出さない。
 */
export function createRunner(deps: EngineDeps, history: RunHistory): Runner {
  const testDeps: EngineDeps = {
    ...deps,
    slack: dryRunSlack,
    approvals: dryRunApprovals,
    sleep: dryRunSleep,
    dryRunWrites: true,
  };
  const simulationDeps: EngineDeps = {
    ...testDeps,
    simulate: true,
    // ステップの側で送らないが、見落としがあっても外に出さない
    async fetch() {
      throw new Error("模擬の実行では外部を呼ばない");
    },
  };
  function depsFor({ mode, simulate }: RunOptions): EngineDeps {
    if (mode !== "test") {
      return deps;
    }
    return simulate ? simulationDeps : testDeps;
  }
  return async function (workflow, trigger, options) {
    const id = options.id ?? crypto.randomUUID();
    const { mode, source } = options;
    // 始まりのログだけがあって終わりが無ければ、途中で切れている
    const { id: workflowId, version } = workflow;
    logEvent("info", "run.started", { runId: id, workflowId, version, mode, source });
    const run = await runWorkflow(workflow, trigger, { ...options, id }, depsFor(options));
    await recordRun(history, run);
    return run;
  };
}
