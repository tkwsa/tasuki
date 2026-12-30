import type { ApprovalStep, JsonObject, JsonValue, LeafStep } from "../schema.ts";
import { lookup, render } from "../template.ts";
import type { EngineDeps, SlackMessage, SlackPoster } from "./deps.ts";
import { StepError, type StepOutcome } from "./runtime.ts";

function stringOrUndefined(value: JsonValue | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

type SlackPostStep = Extract<LeafStep, { type: "slack.post" }>;

type Target = { input: JsonObject; message: SlackMessage; slack: SlackPoster };

/** 投稿先と文を決める。決まらないか、Slack が未設定なら失敗にする */
export function slackTarget(
  step: SlackPostStep | ApprovalStep,
  context: JsonObject,
  deps: EngineDeps,
): Target {
  const channel =
    step.channel === undefined
      ? stringOrUndefined(lookup(context, "trigger.channel"))
      : render(step.channel, context);
  const text = render(step.text, context);
  const threadTs = step.thread ? stringOrUndefined(lookup(context, "trigger.ts")) : undefined;
  const input: JsonObject = { channel: channel ?? null, text };
  if (threadTs !== undefined) {
    input.threadTs = threadTs;
  }

  if (channel === undefined || channel === "") {
    throw new StepError("投稿先チャンネルが決まらない（channel を指定する）", input);
  }
  if (deps.slack === null) {
    throw new StepError("Slack が未設定（SLACK_BOT_TOKEN などの環境変数を確かめる）", input);
  }
  return { input, message: { channel, text, threadTs }, slack: deps.slack };
}

export async function runSlackPost(
  step: SlackPostStep,
  context: JsonObject,
  deps: EngineDeps,
): Promise<StepOutcome> {
  const { input, message, slack } = slackTarget(step, context, deps);
  return { input, output: await slack.postMessage(message) };
}
