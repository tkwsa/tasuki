import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import { useMemo } from "react";
import type { Diagnostic } from "./diagnostics.ts";
import { brokenReferences } from "./edit/references.ts";
import type { Messages } from "./messages.ts";

/** 引けない値の説明を、ステップ（path）ごとに持つ */
export type Warnings = Map<string, string[]>;

/** 引けない値を探す。workflow が null（定義が読めない）なら、先にエラーを直してもらうので何も出さない */
export function useWarnings(
  t: Messages,
  workflow: Workflow | null,
  lines: Map<string, number>,
): { warnings: Warnings; marks: Diagnostic[] } {
  return useMemo(
    function check() {
      const warnings: Warnings = new Map();
      const marks: Diagnostic[] = [];
      for (const reference of workflow === null ? [] : brokenReferences(workflow)) {
        const { path } = reference;
        const message = t.broken(reference);
        warnings.set(path, [...(warnings.get(path) ?? []), message]);
        marks.push({ line: lines.get(path) ?? 1, message, warning: true });
      }
      return { warnings, marks };
    },
    [t, workflow, lines],
  );
}
