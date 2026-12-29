import { createHash, randomUUID } from "node:crypto";
import type { Job } from "./job.ts";

// Cloudflare Workflows の instance id の上限
const MAX_LENGTH = 100;

/**
 * 「どのイベントで、どのワークフローを動かすか」で決まる Job の id。同じイベントが何度届いても同じ id になる。
 * eventKey は元のイベントの識別子で、無いときは重複を見分けられないので毎回別の id にする。
 * Cloud Tasks は連番や共通の接頭辞で遅くなるので、ハッシュを先に置く（後ろのワークフロー id はログで読むため）
 */
export function jobId(
  source: Job["source"],
  eventKey: string | undefined,
  workflowId: string,
): string {
  const key = eventKey === undefined || eventKey === "" ? randomUUID() : eventKey;
  const hash = createHash("sha256")
    .update(JSON.stringify([source, key, workflowId]))
    .digest("hex");
  return `${hash.slice(0, 32)}-${workflowId}`.slice(0, MAX_LENGTH);
}
