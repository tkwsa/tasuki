import type { Step } from "../schema.ts";
import { isObject } from "../template.ts";
import type { EngineDeps, SlackPoster } from "./deps.ts";
import { RejectedError } from "./durable.ts";
import { StepError } from "./runtime.ts";

/** 外へ送り始めたかを覚える、エンジンの依存 */
export function watch(deps: EngineDeps) {
  const state = { sent: false };
  const { fetch: send, slack } = deps;
  async function watchedFetch(...args: Parameters<typeof fetch>): Promise<Response> {
    // 読めない URL は、送る前に fetch が投げる
    state.sent ||= URL.canParse(String(args[0]));
    return send(...args);
  }
  const watchedSlack: SlackPoster | null = slack && {
    postMessage(message) {
      state.sent = true;
      return slack.postMessage(message);
    },
  };
  return { state, deps: { ...deps, fetch: watchedFetch as typeof fetch, slack: watchedSlack } };
}

/** 書き込みを送ったのに、相手側で済んだかどうか分からない失敗か */
export function isUncertain(step: Step, caught: unknown): boolean {
  if (step.type !== "http" || step.method === "GET") {
    return step.type === "slack.post" && !(caught instanceof RejectedError);
  }
  // 応答を読み終えていれば output がある。5xx は、途中まで処理したあとや中継の時間切れでも返る
  const output = caught instanceof StepError ? caught.output : undefined;
  return !(isObject(output) && typeof output.status === "number" && output.status < 500);
}
