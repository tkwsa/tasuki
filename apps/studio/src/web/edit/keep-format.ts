import { type Document, parseDocument, type ToStringOptions } from "yaml";

/** 折り返しを入れない（長い文字列が勝手に複数行に変わらないように） */
const BASE: ToStringOptions = { lineWidth: 0 };

/** 書き出しの癖。元の文書に一番近いものを選ぶ */
const STYLES: ToStringOptions[] = [2, 4].flatMap(function (indent) {
  return [true, false].flatMap(function (indentSeq) {
    return [true, false].map(function (flowCollectionPadding) {
      return { ...BASE, indent, indentSeq, flowCollectionPadding };
    });
  });
});

/** 書き出しで変わるのは空白だけなので、空白を除いた文字の並びで元の文書と位置を合わせる */
function squeeze(text: string): string {
  return text.replace(/\s/g, "");
}

/** 先頭から、空白でない文字を count 個含むところまでの長さ */
function offsetAfter(text: string, count: number): number {
  let seen = 0;
  let at = 0;
  while (seen < count) {
    if (!/\s/.test(text[at] ?? "")) {
      seen++;
    }
    at++;
  }
  return at;
}

function commonStart(a: string[], b: string[]): number {
  let count = 0;
  while (count < a.length && count < b.length && a[count] === b[count]) {
    count++;
  }
  return count;
}

/** base から next で変わった行だけを、source の同じ所に当てる */
function splice(source: string, base: string, next: string): string {
  const [from, to] = [base.split("\n"), next.split("\n")];
  const start = commonStart(from, to);
  const end = commonStart(from.slice(start).reverse(), to.slice(start).reverse());
  const before = squeeze(from.slice(0, start).join("")).length;
  const after = squeeze(from.slice(from.length - end).join("")).length;
  const total = squeeze(source).length;
  // 変わった所の前の行の終わりと、後ろの行の始まり
  const headEnd = before === 0 ? 0 : source.indexOf("\n", offsetAfter(source, before) - 1) + 1;
  const tailChar = after === 0 ? source.length : offsetAfter(source, total - after + 1) - 1;
  const tailStart = after === 0 ? source.length : source.lastIndexOf("\n", tailChar) + 1;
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

function sameData(a: string, b: string): boolean {
  const [left, right] = [parseDocument(a), parseDocument(b)];
  return (
    left.errors.length === 0 &&
    squeeze(a) === squeeze(b) &&
    JSON.stringify(left.toJS()) === JSON.stringify(right.toJS())
  );
}

/**
 * 書き換えた document を文字列にする。そのまま書き出すと文書全体の字下げや空行がそろえられてしまうので、
 * 変わった所だけを source に当てる。当てた結果が書き出しと同じ中身にならないときは、書き出しをそのまま使う
 */
export function printEdited(source: string, document: Document): string {
  let best = { base: "", style: BASE, common: -1 };
  for (const style of STYLES) {
    const base = parseDocument(source).toString(style);
    const common = base === source ? Number.POSITIVE_INFINITY : overlap(source, base);
    if (common > best.common) {
      best = { base, style, common };
    }
  }
  const next = document.toString(best.style);
  if (best.base === source || next === best.base) {
    return next === best.base ? source : next;
  }
  const spliced = splice(source, best.base, next);
  return sameData(spliced, next) ? spliced : next;
}

function overlap(source: string, base: string): number {
  const lines = new Set(source.split("\n"));
  return base.split("\n").filter(function (line) {
    return lines.has(line);
  }).length;
}
