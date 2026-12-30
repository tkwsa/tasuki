import { isMap, isNode, isScalar, visit } from "yaml";
import { printEdited } from "./keep-format.ts";
import { mergeNode } from "./merge-node.ts";
import { open, toKeys } from "./yaml-document.ts";

/** 中のどこかに、ほかの所から参照できる印（&name）が付いているか */
function hasAnchor(node: unknown): boolean {
  let found = false;
  if (isNode(node)) {
    visit(node, {
      Value(_key, value) {
        found ||= value.anchor !== undefined;
      },
    });
  }
  return found;
}

/** ステップの項目を書き換える。value が undefined なら項目を消す */
export function setStepField(
  source: string,
  path: string,
  key: string,
  value: unknown,
): string | null {
  const document = open(source);
  if (document === null || !isMap(document.getIn(toKeys(path), true))) {
    return null;
  }
  const keys = [...toKeys(path), key];
  const current = document.getIn(keys, true);
  if (value === undefined) {
    document.deleteIn(keys);
  } else if (hasAnchor(current)) {
    // 直すと、同じアンカーを使うほかの所まで変わる
    return null;
  } else {
    // 変わった値だけを直し、コメントや引用符の種類は残す
    document.setIn(keys, mergeNode(document, current, value));
  }
  return printEdited(source, document);
}

/** ステップの、読み込む前の値（zod で変換する前の形）。フォームに出すのに使う */
export function rawStep(source: string, path: string): Record<string, unknown> | null {
  const document = open(source);
  const node = document?.getIn(toKeys(path), true);
  return isMap(node) && document !== null ? (node.toJS(document) as Record<string, unknown>) : null;
}

/**
 * ステップの種類を変える。id と if は残し、ほかの項目を消して fields を入れる
 * （同じ Map の上で直すので、id や if に付いたコメントは残る）
 */
export function setStepType(
  source: string,
  path: string,
  fields: Record<string, unknown>,
): string | null {
  const document = open(source);
  const node = document?.getIn(toKeys(path), true);
  if (document === null || !isMap(node)) {
    return null;
  }
  for (const pair of [...node.items]) {
    const key = isScalar(pair.key) ? pair.key.value : pair.key;
    if (key !== "id" && key !== "if") {
      node.delete(pair.key);
    }
  }
  for (const [key, value] of Object.entries(fields)) {
    node.set(key, document.createNode(value));
  }
  return printEdited(source, document);
}
