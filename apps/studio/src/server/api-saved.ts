import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { queuedVersion } from "@tasuki/core/workflow/version.ts";

/** 保存できたときの応答。画面は version を、実行の版と比べるのに使う */
export type Saved = { id: string; version?: string };

export function savedAs(workflow: Workflow): Saved {
  return { id: workflow.id, ...queuedVersion(workflow) };
}
