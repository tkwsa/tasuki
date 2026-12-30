import { positiveIntEnv } from "@tasuki/core/env.ts";
import type { Approvals, EngineDeps, SlackPoster } from "@tasuki/core/workflow/engine.ts";
import type { RunHistory } from "@tasuki/core/workflow/history.ts";
import { createRunner, type Runner, trackInFlight } from "@tasuki/core/workflow/runner.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { httpPolicyEnv, workflowEnv } from "@tasuki/core/workflow-env.ts";
import { createAnthropicLlm } from "@tasuki/llm/anthropic.ts";
import { limitFromEnv } from "@tasuki/llm/from-env.ts";
import type { SqlBatch } from "@tasuki/llm/sql-batch.ts";

export type WorkerRuntime = {
  run: Runner;
  drain: (timeoutMs: number) => Promise<void>;
};

/**
 * 本番の実行でエンジンが使うもの（LLM の上限・環境変数・宛先の制限）。slack は投稿のたびに引く。
 * sql は LLM の共有の上限を記録する場所（無ければ null）
 */
export function liveDeps(
  store: Pick<WorkflowStore, "workflow">,
  slack: () => SlackPoster | null,
  sql: SqlBatch | null,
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
    llm: limitFromEnv(createAnthropicLlm(), sql),
    llmMaxCallsPerRun: positiveIntEnv("LLM_MAX_CALLS_PER_RUN"),
    llmMaxTokensPerRun: positiveIntEnv("LLM_MAX_TOKENS_PER_RUN"),
    workflows(id) {
      return store.workflow(id);
    },
  };
}

/**
 * ワークフローを動かす仕組み一式（エンジンが使うもの・実行中の数え上げ）。Worker と 1 プロセス版で同じものを使う。
 * 1 プロセス版では、Slack につながったかどうかが後で決まる。
 * approvals は、ボタンを受ける口と同じプロセスで動くときだけ渡す
 */
export function createWorkerRuntime(
  store: Pick<WorkflowStore, "workflow">,
  history: RunHistory,
  slack: () => SlackPoster | null,
  sql: SqlBatch | null,
  approvals?: Approvals,
): WorkerRuntime {
  const deps: EngineDeps = liveDeps(store, slack, sql);
  if (approvals !== undefined) {
    deps.approvals = approvals;
  }
  const inFlight = trackInFlight(createRunner(deps, history));
  return { run: inFlight.run, drain: inFlight.drain };
}
