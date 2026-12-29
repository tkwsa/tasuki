import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { queuedVersion } from "@tasuki/core/workflow/version.ts";
import type { Failure, StudioApi } from "./api-client.ts";
import type { Messages } from "./messages.ts";
import type { Route } from "./route.ts";

export type OpenRoute = Extract<Route, { kind: "new" | "workflow" | "run" }>;

/** 場所を開いた結果。定義が無い実行（保存前の定義で試した、名前を変えた）は結果だけを出す */
export type Opened =
  | {
      kind: "workspace";
      id: string | null;
      source: string;
      /** 保存されている定義の版。新しい定義や、読めない定義には無い */
      version?: string;
      errors: string[];
      run: RunResult | null;
    }
  | { kind: "run"; run: RunResult }
  | { kind: "missing" }
  | { kind: "failed" };

/** 無い（404）のと、読めなかった（ログインが切れた・サーバーに届かない）のを分ける */
function notOpened({ status }: Failure): Opened {
  return { kind: status === 404 ? "missing" : "failed" };
}

/** 開く定義（実行の場所なら、その実行のワークフローと結果）を読む */
export async function loadRoute(api: StudioApi, t: Messages, route: OpenRoute): Promise<Opened> {
  if (route.kind === "new") {
    return { kind: "workspace", id: null, source: t.newWorkflowSource, errors: [], run: null };
  }
  const run = route.kind === "run" ? await api.run(route.id) : null;
  if (run !== null && !run.ok) {
    return notOpened(run);
  }
  const id = run === null ? route.id : run.value.workflowId;
  const entry = await api.workflow(id);
  if (!entry.ok) {
    return run === null ? notOpened(entry) : { kind: "run", run: run.value };
  }
  // ファイル名と id の食い違いなど、サーバーでしか分からないエラーは開いた時点で出す
  const errors = entry.value.ok ? [] : entry.value.errors;
  const version = entry.value.ok ? queuedVersion(entry.value.workflow) : {};
  const { source } = entry.value;
  return { kind: "workspace", id, source, ...version, errors, run: run?.value ?? null };
}
