import { logEvent } from "@tasuki/core/log.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { createBotRateLimit } from "./match.ts";

/** bot の投稿で起動できる回数（ワークフローとチャンネルの組ごと、1 分あたり） */
const BOT_RUNS_PER_MINUTE = 5;

/** key（ワークフローとチャンネルの組）で、もう 1 回動かしてよいか */
export type AllowBotRun = (key: string) => boolean | Promise<boolean>;

/** 回数をプロセスのメモリで数える */
export function memoryBotLimit(): AllowBotRun {
  const allow = createBotRateLimit({ max: BOT_RUNS_PER_MINUTE, windowMs: 60_000 });
  return function (key) {
    return allow(key, Date.now());
  };
}

/**
 * bot の投稿で起動するワークフローのうち、回数の上限に収まるものだけを返す（超えたものはログに残す）。
 * 送り直しは別の枠で数える。同じ枠だと、送り直しが続いたときに新しい投稿の分まで使い切って失う
 */
export async function throttleBotRuns(
  allowBotRun: AllowBotRun,
  workflows: Workflow[],
  channel: string,
  retry: boolean,
): Promise<Workflow[]> {
  const allowed: Workflow[] = [];
  for (const workflow of workflows) {
    if (await allowBotRun(`${workflow.id}:${channel}${retry ? ":retry" : ""}`)) {
      allowed.push(workflow);
    } else {
      // bot の投稿での起動が 1 分あたりの上限を超えた
      logEvent("warn", "job.throttled", { workflowId: workflow.id, source: "slack", channel });
    }
  }
  return allowed;
}
