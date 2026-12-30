import type { ConditionForm, Operator } from "./edit/condition-form.ts";

/** 条件のフォームの文言 */
export type ConditionMessages = {
  conditionMode: string;
  conditionModes: Record<ConditionForm["mode"] | "none", string>;
  operators: Record<Operator, string>;
  operator: string;
  operand: string;
  yes: string;
  no: string;
  addCondition: string;
  removeCondition: string;
  invalidNumber: string;
  invalidPattern: string;
};

export const CONDITION_MESSAGES: Record<"ja" | "en", ConditionMessages> = {
  ja: {
    conditionMode: "条件の組み合わせ",
    conditionModes: {
      none: "条件なし",
      one: "1 つの条件",
      all: "すべて満たす",
      any: "どれか満たす",
    },
    operators: {
      equals: "と同じ",
      notEquals: "と違う",
      contains: "を含む",
      matches: "に合う（正規表現）",
      gt: "より大きい",
      gte: "以上",
      lt: "より小さい",
      lte: "以下",
      exists: "値がある",
    },
    operator: "比べ方",
    operand: "比べる相手",
    yes: "はい",
    no: "いいえ",
    addCondition: "条件を足す",
    removeCondition: "この条件を消す",
    invalidNumber: "数値にする",
    invalidPattern: "正規表現として読めない",
  },
  en: {
    conditionMode: "How conditions combine",
    conditionModes: {
      none: "No condition",
      one: "One condition",
      all: "All are true",
      any: "Any is true",
    },
    operators: {
      equals: "equals",
      notEquals: "does not equal",
      contains: "contains",
      matches: "matches (regex)",
      gt: "is greater than",
      gte: "is at least",
      lt: "is less than",
      lte: "is at most",
      exists: "has a value",
    },
    operator: "Comparison",
    operand: "Compare with",
    yes: "Yes",
    no: "No",
    addCondition: "Add a condition",
    removeCondition: "Remove this condition",
    invalidNumber: "Enter a number",
    invalidPattern: "Not a valid regular expression",
  },
};
