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

/**
 * ワークフローを動かす仕組み一式（LLM の上限・環境変数・実行中の数え上げ）。Worker と 1 プロセス版で同じものを使う。
 * slack は投稿のたびに引く（1 プロセス版では Slack につながったかどうかが後で決まる）
 */
export function createWorkerRuntime(
  store: Pick<WorkflowStore, "workflow">,
  history: RunHistory,
  slack: () => SlackPoster | null,
): WorkerRuntime {
  const deps: EngineDeps = {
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
  const inFlight = trackInFlight(createRunner(deps, history));
  return { run: inFlight.run, drain: inFlight.drain };
}
