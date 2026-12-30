import { type Document, parseDocument, type ToStringOptions } from "yaml";
import { splice, squeeze } from "./splice-lines.ts";

/** 長い文字列を折り返したり、\\n を含む文字列を複数行に書き換えたりしない */
const BASE: ToStringOptions = {
  lineWidth: 0,
  doubleQuotedMinMultiLineLength: Number.MAX_SAFE_INTEGER,
};

/** 書き出しの癖。元の文書に一番近いものを選ぶ */
const STYLES: ToStringOptions[] = [2, 4].flatMap(function (indent) {
  return [true, false].flatMap(function (indentSeq) {
    return [true, false].map(function (flowCollectionPadding) {
      return { ...BASE, indent, indentSeq, flowCollectionPadding };
    });
  });
});

function overlap(source: string, base: string): number {
  const lines = new Set(source.split("\n"));
  return base.split("\n").filter(function (line) {
    return lines.has(line);
  }).length;
}

/** 元の文書に近い順に並べた書き出し方。最後は、どの文字列も正しく書ける既定の字下げ */
function stylesFor(source: string): { base: string; style: ToStringOptions }[] {
  const candidates = STYLES.map(function (style) {
    return { style, base: parseDocument(source).toString(style) };
  });
  const [first] = candidates.toSorted(function (a, b) {
    return overlap(source, b.base) - overlap(source, a.base);
  });
  return [...(first === undefined ? [] : [first]), ...candidates.slice(0, 1)];
}

/** text を読むと data になるか */
function reads(text: string, data: string): boolean {
  const document = parseDocument(text);
  return document.errors.length === 0 && JSON.stringify(document.toJS()) === data;
}

/**
 * 書き換えた document を文字列にする。そのまま書き出すと文書全体の字下げや空行がそろえられてしまうので、
 * 変わった所だけを source に当てる。書き出しは文字列の中身を変えることがあるので、どちらも読み直して
 * document と同じ中身になるものだけを返す。無ければ null（アンカーの参照先が消えたときなど）
 */
export function printEdited(source: string, document: Document): string | null {
  try {
    const data = JSON.stringify(document.toJS());
    if (reads(source, data)) {
      return source;
    }
    for (const { base, style } of stylesFor(source)) {
      const next = document.toString(style);
      const aligned = squeeze(base) === squeeze(source);
      const spliced = aligned ? splice(source, base, next) : next;
      if (squeeze(spliced) === squeeze(next) && reads(spliced, data)) {
        return spliced;
      }
      if (reads(next, data)) {
        return next;
      }
    }
  } catch {
    // 参照先の無いアンカーなど、書き出せない文書
  }
  return null;
}
