import * as z from "zod";

const rate = { input: z.number().nonnegative(), output: z.number().nonnegative() };
// 100 万トークンあたりのドル。long は、入力が over トークンを超えたときの単価
const pricesSchema = z.record(
  z.string(),
  z.strictObject({
    ...rate,
    long: z.strictObject({ over: z.number().int().positive(), ...rate }).optional(),
  }),
);

export type Prices = z.infer<typeof pricesSchema>;

/** Claude API の公開価格（2026-12-10 時点）。変わったら LLM_PRICES で上書きする */
const DEFAULT_PRICES: Prices = {
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-6": { input: 4, output: 20 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    long: { over: 100_000, input: 0.5, output: 2.5 },
  },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

/** LLM_PRICES（JSON）の分だけ既定の価格を置き換える。読めなければ起動を止める */
export function pricesFrom(raw: string | undefined): Prices {
  if (raw === undefined || raw === "") {
    return DEFAULT_PRICES;
  }
  try {
    return { ...DEFAULT_PRICES, ...pricesSchema.parse(JSON.parse(raw)) };
  } catch {
    throw new Error(
      'LLM_PRICES は {"モデル": {"input": 4, "output": 20}} の形の JSON にする（100 万トークンあたりのドル）',
    );
  }
}

/** 推定額（100 万分の 1 ドル）。価格の分からないモデルなら undefined */
export function microDollars(
  prices: Prices,
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | undefined {
  // 応答では claude-haiku-4-5-20251001 のように日付が付くことがある
  const name = Object.hasOwn(prices, model) ? model : model.replace(/-\d{8}$/, "");
  const price = Object.hasOwn(prices, name) ? prices[name] : undefined;
  if (price === undefined) {
    return undefined;
  }
  const { long } = price;
  const { input, output } = long !== undefined && inputTokens > long.over ? long : price;
  return Math.ceil(inputTokens * input + outputTokens * output);
}
