import { parseWorkflow, type Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowEntry, WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { definitionVersion } from "@tasuki/core/workflow/version.ts";

type StaticStore = Pick<
  WorkflowStore,
  "workflow" | "workflows" | "list" | "get" | "create" | "update"
>;

/**
 * デプロイのときに同梱した定義（id → YAML）。変わらないので、最初に 1 回だけ読む。
 * 読むのは重いので、リクエストの CPU 時間に数えられない Worker の起動時に呼ぶ
 */
export function staticStore(sources: Record<string, string>): StaticStore {
  const entries = new Map<string, WorkflowEntry & { workflow: Workflow }>();
  for (const [id, source] of Object.entries(sources)) {
    const parsed = parseWorkflow(source);
    if (!parsed.ok) {
      throw new Error(`${id}.yaml: ${parsed.errors.join(", ")}`);
    }
    entries.set(id, { id, source, ok: true, workflow: parsed.workflow });
  }
  /** 版は最初に使うときに付ける（起動時には非同期の処理ができない） */
  async function versioned(entry: WorkflowEntry & { workflow: Workflow }) {
    entry.workflow.version ??= await definitionVersion(entry.source);
    return entry;
  }
  async function find(id: string) {
    const entry = entries.get(id);
    return entry === undefined ? null : versioned(entry);
  }
  async function list() {
    return Promise.all([...entries.values()].map(versioned));
  }
  async function refuse() {
    return { ok: false as const, errors: ["同梱した定義は変えられない"] };
  }
  return {
    async workflows() {
      return (await list()).map(function (entry) {
        return entry.workflow;
      });
    },
    async workflow(id) {
      return (await find(id))?.workflow ?? null;
    },
    list,
    get: find,
    create: refuse,
    update: refuse,
  };
}
