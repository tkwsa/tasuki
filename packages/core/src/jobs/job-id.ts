import type { Job } from "./job.ts";

// Cloudflare Workflows の instance id の上限
const MAX_LENGTH = 100;

/**
 * 「どのイベントで、どのワークフローを動かすか」で決まる Job の id。同じイベントが何度届いても同じ id になる。
 * eventKey は元のイベントの識別子で、無いときは重複を見分けられないので毎回別の id にする。
 * Cloud Tasks は連番や共通の接頭辞で遅くなるので、ハッシュを先に置く（後ろのワークフロー id はログで読むため）
 * デモ（ブラウザ）でも動くよう、node:crypto は使わない
 */
export async function jobId(
  source: Job["source"],
  eventKey: string | undefined,
  workflowId: string,
): Promise<string> {
  const key = eventKey === undefined || eventKey === "" ? crypto.randomUUID() : eventKey;
  const bytes = new TextEncoder().encode(JSON.stringify([source, key, workflowId]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest.subarray(0, 16), function (byte) {
    return byte.toString(16).padStart(2, "0");
  }).join("");
  return `${hash}-${workflowId}`.slice(0, MAX_LENGTH);
}
