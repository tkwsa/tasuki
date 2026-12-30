import { formatJson } from "../format.ts";
import type { FieldKind, FieldSpec } from "./step-catalog.ts";

/** フォームに出す文字列。オブジェクトや配列は整形した JSON にする */
export function toText(kind: FieldKind, value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (kind === "json" || kind === "condition") {
    return formatJson(value);
  }
  return typeof value === "string" ? value : String(value);
}

function isPattern(text: string): boolean {
  try {
    return new RegExp(text) !== null;
  } catch {
    return false;
  }
}

/**
 * フォームの文字列を YAML に書く値にする。空なら undefined（項目を消す）。ただし省けない文字列の項目は
 * "" を書き、文字列の項目は空白だけでもそのまま書く。
 * 数値は読めなければ文字列のまま書く（定義の検証でエラーとして出る）。JSON が読めなければ ok: false
 */
export function fromText(
  { kind, required }: FieldSpec,
  text: string,
): { ok: true; value: unknown } | { ok: false } {
  const isString = kind === "text" || kind === "multiline";
  if (isString && required === true) {
    return { ok: true, value: text };
  }
  if (isString ? text === "" : text.trim() === "") {
    return required === true ? { ok: false } : { ok: true, value: undefined };
  }
  if (kind === "number") {
    const number = Number(text);
    if (required === true && !Number.isFinite(number)) {
      return { ok: false };
    }
    return { ok: true, value: Number.isFinite(number) ? number : text };
  }
  if (kind === "pattern") {
    return isPattern(text) ? { ok: true, value: text } : { ok: false };
  }
  if (kind !== "json" && kind !== "condition") {
    return { ok: true, value: text };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}
