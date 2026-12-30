import { type Document, isMap, isScalar, isSeq, type Node, type YAMLMap, type YAMLSeq } from "yaml";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function same(node: unknown, value: unknown, document: Document): boolean {
  return JSON.stringify((node as Node).toJS(document)) === JSON.stringify(value);
}

function mergeMap(document: Document, map: YAMLMap, value: Record<string, unknown>): void {
  for (const pair of [...map.items]) {
    const key = isScalar(pair.key) ? pair.key.value : pair.key;
    if (!Object.hasOwn(value, String(key))) {
      map.delete(pair.key);
    }
  }
  for (const [key, item] of Object.entries(value)) {
    map.set(key, mergeNode(document, map.get(key, true), item));
  }
}

/** 前後の変わらない要素はそのまま残し、間の要素だけを直す（途中の要素を消しても、ほかのコメントがずれない） */
function mergeSeq(document: Document, seq: YAMLSeq, value: unknown[]): void {
  const old = seq.items;
  let start = 0;
  while (start < old.length && start < value.length && same(old[start], value[start], document)) {
    start++;
  }
  let end = 0;
  while (
    end < old.length - start &&
    end < value.length - start &&
    same(old[old.length - 1 - end], value[value.length - 1 - end], document)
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
  if (isScalar(node) && (value === null || typeof value !== "object")) {
    if (node.value !== value) {
      node.value = value;
    }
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
