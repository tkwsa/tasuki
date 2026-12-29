import { createHmac } from "node:crypto";
import { safeEqual } from "@tasuki/core/safe-equal.ts";
import { isObject } from "@tasuki/core/workflow/template.ts";
import { webhookInput } from "@tasuki/core/workflow/trigger-input.ts";
import type { WebhookProvider } from "./provider.ts";

/** GitHub: X-Hub-Signature-256（sha256=<hex>）で確かめ、X-GitHub-Event と本文の action を読む */
export const github: WebhookProvider = {
  verify(body, headers, secret) {
    const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    return safeEqual(headers.get("x-hub-signature-256") ?? undefined, expected);
  },
  toInput(headers, payload) {
    const action = isObject(payload) && typeof payload.action === "string" ? payload.action : null;
    return webhookInput({
      provider: "github",
      event: headers.get("x-github-event") ?? "",
      action,
      delivery: headers.get("x-github-delivery") ?? "",
      payload,
    });
  },
  deliveryId(headers) {
    return headers.get("x-github-delivery") ?? undefined;
  },
  isPing(headers) {
    return headers.get("x-github-event") === "ping";
  },
};
