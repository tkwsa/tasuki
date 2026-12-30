// Workflows が残せる step の戻り値は 1 MiB まで
export const MAX_SAVED_BYTES = 1_000_000;

/**
 * 文字列を残したときの大きさ。Workflows が中でどう持つかは公開されていないので、大きくなる方で見積もる
 * （JSON にすると引用符が増え、V8 の形では日本語などが 1 文字でも混ざると全部の文字が 2 バイトになる）
 */
export function savedSize(text: string): number {
  const json = new TextEncoder().encode(JSON.stringify(text)).length;
  const wide = /[\u0100-\uffff]/.test(text) ? text.length * 2 : text.length;
  return Math.max(json, wide);
}
