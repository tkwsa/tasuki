import type { JsonObject, JsonValue, Workflow } from "@tasuki/core/workflow/schema.ts";
import { isObject } from "@tasuki/core/workflow/template.ts";
import { sampleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { formatJson } from "./format.ts";

/** テスト用のトリガー入力を読む。空なら null（サーバーがサンプル入力を使う） */
export function parsePayload(
  payload: string,
): { ok: true; value: JsonObject | null } | { ok: false } {
  if (payload.trim() === "") {
    return { ok: true, value: null };
  }
  try {
    const value = JSON.parse(payload) as JsonValue;
    if (isObject(value)) {
      return { ok: true, value };
    }
  } catch {
    // 下で失敗として返す
  }
  return { ok: false };
}

/** 最初に出すトリガー入力（定義が読めればそのトリガーのサンプル入力） */
export function initialPayload(workflow: Workflow | null): string {
  return workflow === null ? "" : formatJson(sampleInput(workflow.trigger));
}
