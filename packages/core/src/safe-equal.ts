import { timingSafeEqual } from "node:crypto";

/** 合言葉や署名を、かかる時間から中身を推し量られないように比べる */
export function safeEqual(actual: string | undefined, expected: string): boolean {
  const a = Buffer.from(actual ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
