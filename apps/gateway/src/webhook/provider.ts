import type { JsonObject, JsonValue, Trigger } from "@tasuki/core/workflow/schema.ts";

/** 外のサービスごとの、署名の確かめ方と入力（共通の形）への変え方 */
export type WebhookProvider = {
  verify: (body: string, headers: Headers, secret: string) => boolean;
  toInput: (headers: Headers, payload: JsonValue) => JsonObject;
  /** 配信の識別子。同じ配信が届き直しても変わらないもの */
  deliveryId: (headers: Headers) => string | undefined;
  /** 登録したときの確かめなど、動かさずに 2xx を返す配信 */
  isPing: (headers: Headers) => boolean;
};

type WebhookTrigger = Extract<Trigger, { type: "webhook" }>;

/** 受けるイベントか。events が無ければ全部、あれば `issues` か `issues.opened` のどちらかが当たれば受ける */
export function acceptsEvent(trigger: WebhookTrigger, input: JsonObject): boolean {
  if (trigger.events === undefined) {
    return true;
  }
  const { event, action } = input;
  return (
    trigger.events.includes(String(event)) ||
    (typeof action === "string" && trigger.events.includes(`${event}.${action}`))
  );
}
