import type { ParseResult } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowEntry } from "@tasuki/core/workflow/store.ts";
import { Hono } from "hono";
import { readJsonBody, type SourceBody, sourceOf } from "./api-body.ts";
import { savedAs } from "./api-saved.ts";
import { createTestRun } from "./api-test-run.ts";
import type { Locale, UiRoutesDeps } from "./routes-deps.ts";

/** 一覧に出す 1 件。定義の本文は詳細でだけ返す */
export type WorkflowSummary = { id: string } & ParseResult;

/** 画面が起動時に読む、サーバーの状態 */
export type StudioState = {
  /** null なら分からない（画面に出さない） */
  slackConnected: boolean | null;
  readOnly: boolean;
  canTest: boolean;
  locale: Locale;
  /** テスト実行で何が実際に起きるかの説明。null なら画面の既定の文言 */
  testRunNote: string | null;
  /** true なら、テスト実行で外部を呼ぶかどうかを画面で選ばせる */
  externalCalls: boolean;
  jobs: { workflowId: string; nextRun: string | null }[];
};

function summary({ source: _source, ...rest }: WorkflowEntry): WorkflowSummary {
  return rest;
}

/**
 * Studio（画面）が使う JSON の API。Host と CSRF の確認は含まない。
 * ネットワークに出すときは createUiApp を使う。直接使うのは、ブラウザの中で動かすデモと、
 * 先にログインを確かめて読み取り専用で出す Cloudflare の画面だけ
 */
export function createStudioApi(deps: UiRoutesDeps): Hono {
  const { store, history } = deps;
  const readOnly = deps.readOnly ?? false;
  const api = new Hono();

  api.get("/state", function (c) {
    const state: StudioState = {
      slackConnected: deps.slackConnected(),
      readOnly,
      canTest: deps.run !== null,
      locale: deps.locale ?? "ja",
      testRunNote: deps.testRunNote ?? null,
      externalCalls: deps.externalCalls ?? true,
      jobs: deps.jobs().map(function (job) {
        return { workflowId: job.workflowId, nextRun: job.nextRun?.toISOString() ?? null };
      }),
    };
    return c.json(state);
  });

  api.get("/workflows", async function (c) {
    return c.json((await store.list()).map(summary));
  });

  api.get("/workflows/:id", async function (c) {
    const entry = await store.get(c.req.param("id"));
    return entry === null ? c.json({ errors: ["not found"] }, 404) : c.json(entry);
  });

  // 読み取り専用では、作成と保存の経路をまとめて断る（テスト実行は保存済みの定義で動かす）
  api.on(["POST", "PUT"], ["/workflows", "/workflows/:id"], async function (c, next) {
    if (readOnly) {
      return c.json({ errors: ["read-only"] }, 403);
    }
    await next();
  });

  api.post("/workflows", async function (c) {
    const source = sourceOf(await readJsonBody<SourceBody>(c));
    if (source === null) {
      return c.json({ errors: ["source"] }, 422);
    }
    const result = await store.create(source);
    return result.ok
      ? c.json(savedAs(result.workflow), 201)
      : c.json({ errors: result.errors }, 422);
  });

  api.put("/workflows/:id", async function (c) {
    const source = sourceOf(await readJsonBody<SourceBody>(c));
    if (source === null) {
      return c.json({ errors: ["source"] }, 422);
    }
    const result = await store.update(c.req.param("id"), source);
    return result.ok ? c.json(savedAs(result.workflow)) : c.json({ errors: result.errors }, 422);
  });

  api.post("/test", createTestRun(deps));

  api.get("/runs", async function (c) {
    return c.json(await history.list(c.req.query("workflow")));
  });

  api.get("/runs/:id", async function (c) {
    const run = await history.get(c.req.param("id"));
    return run === undefined ? c.json({ errors: ["not found"] }, 404) : c.json(run);
  });

  return api;
}
