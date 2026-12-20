import { createHmac, timingSafeEqual } from "node:crypto";
import type { JsonObject, JsonValue, Trigger } from "@tasuki/core/workflow/schema.ts";
import { isObject } from "@tasuki/core/workflow/template.ts";

type WebhookTrigger = Extract<Trigger, { type: "webhook" }>;

/** X-Hub-Signature-256（sha256=<hex>）が本文と鍵に合うか。長さが違っても時間で見分けられないようにする */
export function verifyGithubSignature(
  body: string,
  header: string | undefined,
  secret: string,
): boolean {
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const actual = Buffer.from(header ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** 受けるイベントか。events が無ければ全部、あれば `issues` か `issues.opened` のどちらかが当たれば受ける */
export function acceptsEvent(
  trigger: WebhookTrigger,
  event: string,
  action: string | null,
): boolean {
  if (trigger.events === undefined) {
    return true;
  }
  return (
    trigger.events.includes(event) ||
    (action !== null && trigger.events.includes(`${event}.${action}`))
  );
}

/** GitHub の配信を、ワークフローのトリガー入力（共通の形）にする */
export function githubInput(event: string, delivery: string, payload: JsonValue): JsonObject {
  const action = isObject(payload) && typeof payload.action === "string" ? payload.action : null;
  return { provider: "github", event, action, delivery, payload };
}
