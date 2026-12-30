import { positiveIntEnv } from "@tasuki/core/env.ts";
import type { EngineDeps, SlackPoster } from "@tasuki/core/workflow/engine.ts";
import type { RunHistory } from "@tasuki/core/workflow/history.ts";
import { createRunner, type Runner, trackInFlight } from "@tasuki/core/workflow/runner.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { httpPolicyEnv, workflowEnv } from "@tasuki/core/workflow-env.ts";
import { createAnthropicLlm } from "@tasuki/llm/anthropic.ts";
import { limitConcurrency } from "@tasuki/llm/limit.ts";

export type WorkerRuntime = {
  run: Runner;
  drain: (timeoutMs: number) => Promise<void>;
};

/** 本番の実行でエンジンが使うもの（LLM の上限・環境変数・宛先の制限）。slack は投稿のたびに引く */
export function liveDeps(
  store: Pick<WorkflowStore, "workflow">,
  slack: () => SlackPoster | null,
): EngineDeps {
  return {
    get slack() {
      return slack();
    },
    // Cloudflare Workers の fetch は、オブジェクトのメソッドとして呼ぶと失敗する
    fetch(input, init) {
      return fetch(input, init);
    },
    http: httpPolicyEnv(),
    env: workflowEnv(process.env),
    llm: limitConcurrency(createAnthropicLlm(), positiveIntEnv("LLM_MAX_CONCURRENCY")),
    llmMaxCallsPerRun: positiveIntEnv("LLM_MAX_CALLS_PER_RUN"),
    workflows(id) {
      return store.workflow(id);
    },
  };
}

/**
 * ワークフローを動かす仕組み一式（エンジンが使うもの・実行中の数え上げ）。Worker と 1 プロセス版で同じものを使う。
 * 1 プロセス版では、Slack につながったかどうかが後で決まる
 */
export function createWorkerRuntime(
  store: Pick<WorkflowStore, "workflow">,
  history: RunHistory,
  slack: () => SlackPoster | null,
): WorkerRuntime {
  const inFlight = trackInFlight(createRunner(liveDeps(store, slack), history));
  return { run: inFlight.run, drain: inFlight.drain };
}
