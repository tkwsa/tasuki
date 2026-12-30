import {
  type Document,
  isMap,
  isNode,
  isScalar,
  isSeq,
  type Node,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** キーの順に左右されない比較用の文字列 */
function canonical(value: unknown): string {
  return JSON.stringify(value, function sortKeys(_key, item: unknown) {
    return isRecord(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(function ([a], [b]) {
            return a < b ? -1 : 1;
          }),
        )
      : item;
  });
}

/** node を読んだ値が value と同じか（キーの順は問わない） */
export function sameValue(document: Document, node: unknown, value: unknown): boolean {
  return isNode(node) && canonical(node.toJS(document)) === canonical(value);
}

function mergeMap(document: Document, map: YAMLMap, value: Record<string, unknown>): void {
  function keyOf(pair: YAMLMap["items"][number]): string {
    return String(isScalar(pair.key) ? pair.key.value : pair.key);
  }
  map.items = map.items.filter(function (pair) {
    return Object.hasOwn(value, keyOf(pair));
  });
  for (const [key, item] of Object.entries(value)) {
    // 数値や真偽のキーもあるので、文字列にして探す
    const pair = map.items.find(function (candidate) {
      return keyOf(candidate) === key;
    });
    if (pair === undefined) {
      map.set(key, document.createNode(item));
    } else {
      pair.value = mergeNode(document, pair.value, item);
    }
  }
}

/** 前後の変わらない要素はそのまま残し、間の要素だけを直す（途中の要素を消しても、ほかのコメントがずれない） */
function mergeSeq(document: Document, seq: YAMLSeq, value: unknown[]): void {
  const old = seq.items;
  let start = 0;
  while (
    start < old.length &&
    start < value.length &&
    sameValue(document, old[start], value[start])
  ) {
    start++;
  }
  let end = 0;
  while (
    end < old.length - start &&
    end < value.length - start &&
    sameValue(document, old[old.length - 1 - end], value[value.length - 1 - end])
  ) {
    end++;
  }
  const middle = value.slice(start, value.length - end).map(function (item, index) {
    const at = start + index;
    return mergeNode(document, at < old.length - end ? old[at] : undefined, item);
  });
  seq.items = [...old.slice(0, start), ...middle, ...old.slice(old.length - end)];
}

/** node の中身を value に合わせる。変わらない所のコメントと書き方（引用符・1 行書き）は残す */
export function mergeNode(document: Document, node: unknown, value: unknown): Node {
  if (sameValue(document, node, value)) {
    return node as Node;
  }
  if (isScalar(node) && (value === null || typeof value !== "object")) {
    node.value = value;
    return node;
  }
  if (isMap(node) && isRecord(value)) {
    mergeMap(document, node, value);
    return node;
  }
  if (isSeq(node) && Array.isArray(value)) {
    mergeSeq(document, node, value);
    return node;
  }
  return document.createNode(value) as Node;
}
