/** 条件のフォームで選べる比べ方と、比べる相手の種類 */
export const OPERATORS = {
  equals: "text",
  notEquals: "text",
  contains: "text",
  matches: "text",
  gt: "number",
  gte: "number",
  lt: "number",
  lte: "number",
  exists: "boolean",
} as const;

export type Operator = keyof typeof OPERATORS;
export type Row = { value: string; operator: Operator; operand: string | number | boolean };

/** one は 1 つの比較をそのまま書いた形、all / any は並べた形 */
export type ConditionForm = { mode: "one" | "all" | "any"; rows: Row[] };

export const NEW_ROW: Row = { value: "{{ trigger.text }}", operator: "exists", operand: true };

function readRow(raw: unknown): Row | null {
  if (typeof raw !== "object" || raw === null || !("value" in raw)) {
    return null;
  }
  const { value, ...rest } = raw;
  const [entry, ...more] = Object.entries(rest);
  if (typeof value !== "string" || entry === undefined || more.length > 0) {
    return null;
  }
  const [operator, operand] = entry as [Operator, Row["operand"]];
  const kind = Object.hasOwn(OPERATORS, operator) ? OPERATORS[operator] : null;
  return typeof operand === (kind === "text" ? "string" : kind)
    ? { value, operator, operand }
    : null;
}

/** YAML に書いてある条件をフォームの形にする。フォームで表せなければ null（JSON で直す） */
export function readCondition(raw: unknown): ConditionForm | null {
  const single = readRow(raw);
  if (single !== null) {
    return { mode: "one", rows: [single] };
  }
  const [entry, ...more] = typeof raw === "object" && raw !== null ? Object.entries(raw) : [];
  const [mode, items] = entry ?? [];
  if ((mode !== "all" && mode !== "any") || more.length > 0 || !Array.isArray(items)) {
    return null;
  }
  const rows = items.map(readRow).filter(function (row) {
    return row !== null;
  });
  return rows.length === items.length && rows.length > 0 ? { mode, rows } : null;
}

/** フォームの形を YAML に書く値にする */
export function writeCondition({ mode, rows }: ConditionForm): Record<string, unknown> {
  const items = rows.map(function ({ value, operator, operand }) {
    return { value, [operator]: operand };
  });
  return mode === "one" ? { ...items[0] } : { [mode]: items };
}

/** 比べ方を変える。相手の値は、新しい比べ方で使える形なら引き継ぐ */
export function withOperator({ value, operator: old, operand }: Row, operator: Operator): Row {
  const kind = OPERATORS[operator];
  if (kind === "boolean") {
    return { value, operator, operand: true };
  }
  if (kind === "number") {
    const number = typeof operand === "string" && operand.trim() !== "" ? Number(operand) : operand;
    const usable = typeof number === "number" && Number.isFinite(number);
    return { value, operator, operand: usable ? number : 0 };
  }
  const text = OPERATORS[old] === "boolean" ? "" : String(operand);
  if (operator !== "matches" || old === "matches") {
    return { value, operator, operand: text };
  }
  // 書いてあった文字のとおりに合う正規表現にする。空は書けないので、何にでも合う形から始める
  const literal = text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return { value, operator, operand: literal === "" ? "." : literal };
}
