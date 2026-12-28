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

/** bot の投稿で起動するワークフローのうち、回数の上限に収まるものだけを返す（超えたものはログに残す） */
export async function throttleBotRuns(
  allowBotRun: AllowBotRun,
  workflows: Workflow[],
  channel: string,
): Promise<Workflow[]> {
  const allowed: Workflow[] = [];
  for (const workflow of workflows) {
    if (await allowBotRun(`${workflow.id}:${channel}`)) {
      allowed.push(workflow);
    } else {
      console.warn(
        `[slack] bot の投稿での起動が 1 分あたりの上限を超えたので止めた（${workflow.id} / ${channel}）`,
      );
    }
  }
  return allowed;
}
