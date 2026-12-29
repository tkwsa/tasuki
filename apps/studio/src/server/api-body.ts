import type { JsonValue } from "@tasuki/core/workflow/schema.ts";
import { isObject } from "@tasuki/core/workflow/template.ts";
import type { Context } from "hono";

/** 定義を保存するときの本文 */
export type SourceBody = { source?: unknown };

/** 本文の source が文字列ならそれを、でなければ null（JSON の数値などを定義として読ませない） */
export function sourceOf(body: { source?: unknown } | null): string | null {
  return typeof body?.source === "string" ? body.source : null;
}

/**
 * テスト実行の本文。id が null なら新しい定義、payload が null ならサンプル入力で動かす。
 * pins（ステップ id ごとの固定した出力）と until（ここまで動かす）はデバッグ用。stream なら途中経過を SSE で返す。
 * simulate なら外部（http・llm）を呼ばずに動かす
 */
export type TestRunBody = {
  id?: unknown;
  source?: unknown;
  payload?: JsonValue;
  pins?: JsonValue;
  until?: JsonValue;
  stream?: JsonValue;
  simulate?: JsonValue;
};

/** デバッグ用の指定を読む。形が違えば null */
export function debugOf(
  body: TestRunBody,
): { pins?: Record<string, JsonValue>; until?: string } | null {
  const { pins, until } = body;
  if (
    (pins !== undefined && !isObject(pins)) ||
    (until !== undefined && typeof until !== "string")
  ) {
    return null;
  }
  return {
    ...(pins === undefined || !isObject(pins) ? {} : { pins }),
    ...(until === undefined ? {} : { until }),
  };
}

/**
 * JSON の本文を読む。JSON でない本文（フォームや text/plain）は読まずに null を返す。
 * 他サイトのフォームは JSON を送れない（送るには CORS の事前確認が要る）ので、CSRF の受け口にならない
 */
export async function readJsonBody<T extends object>(c: Context): Promise<T | null> {
  if (!(c.req.header("content-type") ?? "").startsWith("application/json")) {
    return null;
  }
  try {
    const body = (await c.req.json()) as JsonValue;
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as T) : null;
  } catch {
    return null;
  }
}
