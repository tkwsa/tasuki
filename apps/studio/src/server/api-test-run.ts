import type { RunEvent } from "@tasuki/core/workflow/engine.ts";
import { parseWorkflow } from "@tasuki/core/workflow/schema.ts";
import { isObject } from "@tasuki/core/workflow/template.ts";
import { sampleInput } from "@tasuki/core/workflow/trigger-input.ts";
import { withVersion } from "@tasuki/core/workflow/version.ts";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { debugOf, readJsonBody, sourceOf, type TestRunBody } from "./api-body.ts";
import type { UiRoutesDeps } from "./routes-deps.ts";

/** 定義のソースを決める。読み取り専用なら、送られた定義ではなく保存されている定義で動かす */
async function resolveSource(
  deps: UiRoutesDeps,
  body: TestRunBody,
): Promise<{ source: string } | { status: 403 | 404 | 422; errors: string[] }> {
  if (!(deps.readOnly ?? false)) {
    const source = sourceOf(body);
    return source === null ? { status: 422, errors: ["source"] } : { source };
  }
  // 新しい定義（保存されていない定義）は動かさない
  if (typeof body.id !== "string") {
    return { status: 403, errors: ["read-only"] };
  }
  const entry = await deps.store.get(body.id);
  if (entry === null) {
    return { status: 404, errors: ["not found"] };
  }
  // 詳細と同じ判定にする（ファイル名と id が食い違う定義などは動かさない）
  return entry.ok ? { source: entry.source } : { status: 422, errors: entry.errors };
}

/** 保存前の定義で（読み取り専用なら保存されている定義で）、Slack へは投稿せずに動かす */
export function createTestRun(deps: UiRoutesDeps) {
  const { run: runWorkflow } = deps;
  return async function testRun(c: Context) {
    if (runWorkflow === null) {
      return c.json({ errors: ["test run is disabled"] }, 403);
    }
    const body = (await readJsonBody<TestRunBody>(c)) ?? {};
    const resolved = await resolveSource(deps, body);
    if ("errors" in resolved) {
      return c.json({ errors: resolved.errors }, resolved.status);
    }
    const { source } = resolved;
    const parsed = await withVersion(parseWorkflow(source), source);
    if (!parsed.ok) {
      return c.json({ errors: parsed.errors }, 422);
    }
    const payload = body.payload ?? null;
    if (payload !== null && !isObject(payload)) {
      return c.json({ errors: ["payload"] }, 422);
    }
    const debug = debugOf(body);
    if (debug === null) {
      return c.json({ errors: ["debug"] }, 422);
    }
    // 読めない値を「実際に呼ぶ」と取り違えない
    const { simulate = false } = body;
    if (typeof simulate !== "boolean") {
      return c.json({ errors: ["simulate"] }, 422);
    }
    const trigger = payload ?? sampleInput(parsed.workflow.trigger);
    const options = { mode: "test" as const, source: "ui" as const, simulate };
    if (body.stream !== true) {
      const { signal } = c.req.raw;
      return c.json(
        await runWorkflow(parsed.workflow, trigger, { ...options, debug: { ...debug, signal } }),
      );
    }
    // 途中経過（event）を流し、最後に結果（result）を送る。画面が閉じたら実行も止める
    return streamSSE(
      c,
      async function send(stream) {
        // 書き込みは 1 本の鎖にして順に送る（イベントごとの Promise を溜めない）
        let tail = Promise.resolve();
        function onEvent(event: RunEvent) {
          tail = tail.then(function write() {
            return stream.writeSSE({ event: "event", data: JSON.stringify(event) });
          });
        }
        const closed = new AbortController();
        stream.onAbort(function stop() {
          closed.abort();
        });
        const signal = AbortSignal.any([closed.signal, c.req.raw.signal]);
        const run = await runWorkflow(parsed.workflow, trigger, {
          ...options,
          debug: { ...debug, onEvent, signal },
        });
        await tail;
        await stream.writeSSE({ event: "result", data: JSON.stringify(run) });
      },
      async function onError(error, stream) {
        // 実行そのものが例外で止まったときは、理由を画面に返す
        await stream.writeSSE({ event: "error", data: (error as Error).message });
      },
    );
  };
}
