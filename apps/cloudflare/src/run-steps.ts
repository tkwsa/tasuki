import type { WorkflowStep } from "cloudflare:workers";
import { booleanEnv } from "@tasuki/core/env.ts";
import type { Job } from "@tasuki/core/jobs/job.ts";
import { checkDefinition } from "@tasuki/core/jobs/job-problem.ts";
import { replyFailure } from "@tasuki/core/jobs/reply-failure.ts";
import { logEvent } from "@tasuki/core/log.ts";
import { isResumable, runWorkflow, type SlackPoster } from "@tasuki/core/workflow/engine.ts";
import type { RunHistory } from "@tasuki/core/workflow/history.ts";
import { recordRun } from "@tasuki/core/workflow/run-record.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import type { SqlBatch } from "@tasuki/llm/sql-batch.ts";
import { liveDeps } from "@tasuki/worker/runtime.ts";
import { instanceApprovals } from "./approvals.ts";
import { durableSteps } from "./durable-steps.ts";
import { RECORD, RUN_ONCE, STARTED_BEFORE } from "./step-config.ts";
import { RUN, type StepStarts } from "./step-starts.ts";

/** 最初に決めて残すこと。workflow が null なら、まとめて 1 つの step で動かす */
type Plan = { startedAt: string; token: string; workflow: Workflow | null };

type Context = {
  store: Pick<WorkflowStore, "workflow">;
  history: RunHistory;
  starts: StepStarts;
  slack: () => SlackPoster | null;
  sql: SqlBatch;
};

/** 履歴にはもう残したので、何もしない */
async function skipped(): Promise<void> {}

/**
 * ステップごとに結果を残しながら動かす（試験的）。動かせない形の定義なら false を返す。
 * instance が落ちるたびに最初から呼ばれるので、step の外には何度動いても同じことだけを書く。
 * 定義は最初に中身ごと残し、待っている間に別の版がデプロイされても、残した定義で続ける
 */
export async function runSteps(
  job: Job,
  step: WorkflowStep,
  { store, history, starts, slack, sql }: Context,
): Promise<boolean> {
  const planned = await step.do("plan", RECORD, async function () {
    const found = await store.workflow(job.workflowId);
    const checked = checkDefinition(job, found, booleanEnv("RUN_OTHER_VERSION"));
    const workflow = checked.ok && isResumable(checked.workflow) ? checked.workflow : null;
    if (workflow !== null) {
      const { id: runId, workflowId, source } = job;
      const { version } = workflow;
      logEvent("info", "run.started", { runId, workflowId, version, mode: "live", source });
    }
    const token = crypto.randomUUID();
    const plan: Plan = { startedAt: new Date().toISOString(), token, workflow };
    return JSON.stringify(plan);
  });
  const { startedAt, token, workflow } = JSON.parse(planned) as Plan;
  if (workflow === null) {
    return false;
  }
  const claimed = await step.do("claim", RECORD, async function () {
    return (await starts.mark(RUN, token)).first ? "first" : "started-before";
  });
  if (claimed !== "first") {
    throw new Error(STARTED_BEFORE);
  }
  const deps = liveDeps(store, slack, sql);
  const run = await runWorkflow(
    workflow,
    job.trigger,
    { id: job.id, mode: "live", source: job.source, startedAt },
    { ...deps, durable: durableSteps(step, starts), approvals: instanceApprovals(step) },
  );
  await step.do("record", RECORD, async function () {
    // 書けなければ投げて、この step だけをやり直す（recordRun の保存は、書けなくても投げないので使わない）
    await history.addIfMissing(run);
    await recordRun({ add: skipped }, run);
    return run.cause ?? run.status;
  });
  await step.do("reply", RUN_ONCE, async function () {
    try {
      if ((await starts.mark("reply")).first) {
        await replyFailure(job, run, fetch);
      }
    } catch (error) {
      // 実行は終わっているので、返せなくても途中で切れたことにしない
      const { id: jobId, workflowId, source } = job;
      logEvent("error", "job.reply_failed", {
        jobId,
        workflowId,
        source,
        error: (error as Error).message,
      });
    }
    return "done";
  });
  return true;
}
