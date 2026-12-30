const SIGNIFICANT = /(?!,\s*[\]}])(?!(?<=[|>][+-]?)\d[+-]?[ \t]*\n)\S/g;

/** 書き出しで変わるのは空白・1 行書きの末尾のカンマ・ブロック文字列の字下げの数（|4 の 4）なので、それを除いた文字の並びで元の文書と位置を合わせる */
export function squeeze(text: string): string {
  return marks(text)
    .map(function (at) {
      return text[at];
    })
    .join("");
}

/** 位置合わせに使う文字の場所 */
function marks(text: string): number[] {
  return [...text.matchAll(SIGNIFICANT)].map(function (match) {
    return match.index;
  });
}

function commonStart(a: string[], b: string[]): number {
  let count = 0;
  while (count < a.length && count < b.length && a[count] === b[count]) {
    count++;
  }
  return count;
}

/** base から next で変わった行だけを、source の同じ所に当てる */
export function splice(source: string, base: string, next: string): string {
  const [from, to] = [base.split("\n"), next.split("\n")];
  const start = commonStart(from, to);
  const end = commonStart(from.slice(start).reverse(), to.slice(start).reverse());
  const at = marks(source);
  const before = marks(from.slice(0, start).join("\n")).length;
  const after = marks(from.slice(from.length - end).join("\n")).length;
  // 変わった所の前の行の終わりと、後ろの行の始まり
  const headEnd = before === 0 ? 0 : source.indexOf("\n", at[before - 1]) + 1;
  const tailStart =
    after === 0 ? source.length : source.lastIndexOf("\n", at[at.length - after]) + 1;
  const head = before > 0 && headEnd === 0 ? `${source}\n` : source.slice(0, headEnd);
  const changed = to.slice(start, to.length - end);
  const old = source.slice(headEnd, tailStart);
  // 前後の空行は書き出しで 1 行に詰まるので、元の空行を使う
  const blank = old.trim() === "";
  const gapFirst = start === 0 || changed[0] === "" || from[start - 1] === "";
  const lead = blank && !gapFirst ? "" : (/^(?:[ \t]*\n)*/.exec(old)?.[0] ?? "");
  const tail = blank && gapFirst ? "" : (/(?<=^|\n)(?:[ \t]*\n)*$/.exec(old)?.[0] ?? "");
  const body = changed.join("\n").replace(/^\n+|\n+$/g, "");
  // 消したときは、前後の空行を重ねない
  const middle = body === "" ? lead || tail : `${lead}${body}\n${tail}`;
  return head + middle + source.slice(tailStart);
}
