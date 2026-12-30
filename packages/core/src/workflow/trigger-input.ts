import type { JsonObject, JsonValue, Trigger } from "./schema.ts";

type ScheduleTrigger = Extract<Trigger, { type: "schedule" }>;

/** 定期実行で起動したときのトリガー入力 */
export function scheduleInput(trigger: ScheduleTrigger, now: Date = new Date()): JsonObject {
  return {
    channel: trigger.channel,
    firedAt: now.toISOString(),
  };
}

/** Webhook で起動したときのトリガー入力。どの provider もこの形にそろえる */
export function webhookInput(input: {
  provider: string;
  event: string;
  action: string | null;
  delivery: string;
  payload: JsonValue;
}): JsonObject {
  return { ...input };
}

const SAMPLE_USER = "U0123456789";
const SAMPLE_CHANNEL = "C0123456789";
const SAMPLE_BOT = "B0123456789";
const SAMPLE_ALERT = "[ALERT] API error rate is 7% (threshold 5%)";

/**
 * 画面からテスト実行するときの、トリガーごとのサンプル入力。
 * 受け口から起動したときの入力（Slack は gateway の slack/dispatch.ts、Webhook は webhook/github.ts）と同じ形にする。
 */
export function sampleInput(trigger: Trigger, now: Date = new Date()): JsonObject {
  switch (trigger.type) {
    case "command":
      return { user: SAMPLE_USER, channel: SAMPLE_CHANNEL, command: trigger.command, text: "" };
    case "message":
    case "mention":
      return {
        user: SAMPLE_USER,
        channel: SAMPLE_CHANNEL,
        text: trigger.bots ? SAMPLE_ALERT : "hello",
        ts: (now.getTime() / 1000).toFixed(6),
        // bot の投稿でも起動するトリガーなら、アラートなど、bot の投稿として試せる形にする
        ...(trigger.bots ? { bot: SAMPLE_BOT } : {}),
      };
    case "schedule":
      return scheduleInput(trigger, now);
    case "webhook": {
      // 受けるイベントの最初の 1 つ（無ければ push）として試す
      const [event = "push", action = null] = (trigger.events?.[0] ?? "push").split(".");
      return webhookInput({
        provider: trigger.provider,
        event,
        action,
        delivery: "sample",
        payload: {},
      });
    }
  }
}
