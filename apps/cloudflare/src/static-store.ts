import { parseWorkflow, type Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";

/**
 * デプロイのときに同梱した定義（id → YAML）。変わらないので、最初に 1 回だけ読む。
 * 読むのは重いので、リクエストの CPU 時間に数えられない Worker の起動時に呼ぶ
 */
export function staticStore(
  sources: Record<string, string>,
): Pick<WorkflowStore, "workflow" | "workflows"> {
  const workflows = new Map<string, Workflow>();
  for (const [id, source] of Object.entries(sources)) {
    const parsed = parseWorkflow(source);
    if (!parsed.ok) {
      throw new Error(`${id}.yaml: ${parsed.errors.join(", ")}`);
    }
    workflows.set(id, parsed.workflow);
  }
  return {
    async workflows() {
      return [...workflows.values()];
    },
    async workflow(id) {
      return workflows.get(id) ?? null;
    },
  };
}
