import type { RunEvent, RunResult } from "@tasuki/core/workflow/engine.ts";
import type { WorkflowEntry } from "@tasuki/core/workflow/store.ts";
import type { StudioState, WorkflowSummary } from "../server/api.ts";
import type { Saved } from "../server/api-saved.ts";
import { streamRun, type TestRunRequest } from "./debug/stream-run.ts";
import { type Fetch, type Result, sendRequest } from "./result.ts";

export type { Failure, Result } from "./result.ts";

export type { StudioState, WorkflowSummary };

/** Studio が使う API。fetch を差し替えると、デモのようにブラウザの中のサーバーへ送れる */
export type StudioApi = ReturnType<typeof createApiClient>;

export function createApiClient(send: Fetch, base = "/api") {
  async function call<T>(method: string, path: string, body?: object): Promise<Result<T>> {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.headers = { "content-type": "application/json" };
      init.body = JSON.stringify(body);
    }
    const sent = await sendRequest(send, `${base}${path}`, init);
    if (!sent.ok) {
      return sent;
    }
    const json = (await sent.response.json().catch(function () {
      return null;
    })) as T | null;
    return json === null
      ? { ok: false, status: sent.response.status, errors: [] }
      : { ok: true, value: json };
  }

  return {
    state() {
      return call<StudioState>("GET", "/state");
    },
    workflows() {
      return call<WorkflowSummary[]>("GET", "/workflows");
    },
    workflow(id: string) {
      return call<WorkflowEntry>("GET", `/workflows/${encodeURIComponent(id)}`);
    },
    /** id が null なら新しく作る */
    save(id: string | null, source: string) {
      return id === null
        ? call<Saved>("POST", "/workflows", { source })
        : call<Saved>("PUT", `/workflows/${encodeURIComponent(id)}`, { source });
    },
    /** onEvent を渡すと途中経過を受け取りながら待つ。signal で途中で止められる */
    testRun(request: TestRunRequest, onEvent?: (event: RunEvent) => void, signal?: AbortSignal) {
      if (onEvent === undefined) {
        return call<RunResult>("POST", "/test", request);
      }
      return streamRun(send, `${base}/test`, request, onEvent, signal);
    },
    runs(workflowId?: string) {
      const query = workflowId === undefined ? "" : `?workflow=${encodeURIComponent(workflowId)}`;
      return call<RunResult[]>("GET", `/runs${query}`);
    },
    run(id: string) {
      return call<RunResult>("GET", `/runs/${encodeURIComponent(id)}`);
    },
  };
}
