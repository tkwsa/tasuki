import { logEvent } from "../log.ts";
import type { RunCause } from "../workflow/engine.ts";
import type { Workflow } from "../workflow/schema.ts";
import { shortVersion } from "../workflow/version.ts";
import type { Job } from "./job.ts";

type Problem = { cause: RunCause; message: string };

const MISSING: Problem = {
  cause: "missing-definition",
  message: "ワークフローの定義が無いか読めない",
};

/** 動かせる定義か、動かせない理由。積んだときと版が違えば、runOtherVersion でない限り動かさない */
export function checkDefinition(
  job: Job,
  workflow: Workflow | null,
  runOtherVersion: boolean,
): { ok: true; workflow: Workflow } | ({ ok: false } & Problem) {
  if (workflow === null) {
    return { ok: false, ...MISSING };
  }
  const { version } = workflow;
  if (job.version === undefined || version === undefined || job.version === version) {
    return { ok: true, workflow };
  }
  logEvent("warn", "job.version_changed", {
    jobId: job.id,
    workflowId: job.workflowId,
    queuedVersion: job.version,
    version,
  });
  if (runOtherVersion) {
    return { ok: true, workflow };
  }
  const change = `${shortVersion(job.version)} → ${shortVersion(version)}`;
  const message = `受けたあとに定義が変わったので動かさなかった（${change}）。起動し直すと、新しい定義で動く`;
  return { ok: false, cause: "version-mismatch", message };
}
