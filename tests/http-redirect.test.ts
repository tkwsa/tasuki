import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type HttpPolicy,
  parseAllowedHosts,
} from "../packages/core/src/workflow/engine/http-policy.ts";
import { runWorkflow } from "../packages/core/src/workflow/engine.ts";
import { fakeDeps, load } from "./helpers.ts";

type Sent = { url: string; method: string; headers: Record<string, string>; body: unknown };

const FROM = "https://api.example.com/a";
const TO = "https://files.example.org/b";
const HEADERS = {
  Authorization: "k1-secret",
  "X-API-Key": "k2-secret",
  "Content-Type": "text/plain",
  Accept: "text/csv",
};

/** http ステップを 1 つ、決めたリダイレクトのあとに成功を返す fetch で動かす */
const run = async (
  { method = "GET", cross = false, url = FROM, http = {} as HttpPolicy },
  ...redirects: [status: number, location: string][]
) => {
  const sent: Sent[] = [];
  const send = (async (target: string, init: RequestInit) => {
    assert.equal(init.redirect, "manual");
    sent.push({
      url: target,
      method: init.method ?? "",
      headers: init.headers as Record<string, string>,
      body: init.body,
    });
    const next = redirects.shift();
    return next === undefined
      ? Response.json({ ok: true })
      : new Response(null, { status: next[0], headers: { location: next[1] } });
  }) as typeof fetch;
  const step = {
    id: "get",
    type: "http",
    url,
    method,
    headers: HEADERS,
    ...(method === "GET" ? {} : { body: "k3-secret" }),
    ...(cross ? { crossOriginRedirects: true } : {}),
  };
  const result = await runWorkflow(
    load(`  - ${JSON.stringify(step)}\n`),
    {},
    { mode: "live", source: "ui" },
    { ...fakeDeps(), fetch: send, http },
  );
  return { sent, status: result.status, error: result.error?.message ?? "" };
};

const listed = { allowedHosts: parseAllowedHosts("api.example.com, *.example.org") };

describe("http ステップのリダイレクト", () => {
  it("同じオリジンの中は、fetch と同じ決まりで追う", async () => {
    for (const [method, status, next] of [
      ["GET", 301, "GET"],
      ["GET", 308, "GET"],
      ["POST", 301, "GET"],
      ["POST", 302, "GET"],
      ["POST", 303, "GET"],
      ["PUT", 303, "GET"],
      ["PUT", 302, "PUT"],
      ["POST", 307, "POST"],
      ["POST", 308, "POST"],
    ] as const) {
      const { sent } = await run({ method }, [status, "/b"]);
      const label = `${method} ${status}`;
      assert.equal(sent[1]?.url, "https://api.example.com/b", label);
      assert.equal(sent[1]?.method, next, label);
      // ボディを落とすときは、ボディのヘッダーも落とす。認証は同じ相手なので残す
      const dropped = method !== next;
      assert.equal(sent[1]?.body, dropped || method === "GET" ? undefined : "k3-secret", label);
      assert.equal("Content-Type" in (sent[1]?.headers ?? {}), !dropped, label);
      assert.equal(sent[1]?.headers["X-API-Key"], "k2-secret", label);
    }
  });

  it("別のオリジンへは、宛先を許可していてもいなくても既定で追わない", async () => {
    for (const http of [{}, listed]) {
      for (const [method, status] of [
        ["GET", 302],
        ["POST", 303],
        ["POST", 307],
      ] as const) {
        const { sent, error } = await run({ method, http }, [status, TO]);
        assert.equal(sent.length, 1);
        assert.match(error, /別のオリジンへのリダイレクトは追わない（.+ → https:\/\/files/);
      }
    }
    // ポートだけ、プロトコルだけ違っても別のオリジン
    assert.equal((await run({}, [302, "https://api.example.com:8443/"])).sent.length, 1);
    assert.equal((await run({ url: "http://a.test/" }, [301, "https://a.test/"])).sent.length, 1);
  });

  it("許したときも、秘密の入りうるヘッダーとボディは渡さない", async () => {
    for (const method of ["GET", "POST"]) {
      const { sent, status } = await run({ method, cross: true }, [302, TO], [302, FROM]);
      assert.equal(status, "succeeded");
      const bare = { method: "GET", headers: { Accept: "text/csv" }, body: undefined };
      assert.deepEqual(sent[1], { url: TO, ...bare });
      // 元のオリジンに戻っても、外したものは付け直さない
      assert.deepEqual(sent[2], { url: FROM, ...bare });
    }
  });

  it("許したときも、書き込みは別のオリジンへ送り直さない", async () => {
    for (const [method, status] of [
      ["POST", 307],
      ["POST", 308],
      ["DELETE", 302],
    ] as const) {
      const { sent, error } = await run({ method, cross: true }, [status, TO]);
      assert.equal(sent.length, 1);
      assert.match(error, /別のオリジンへ送り直さない/);
      assert.doesNotMatch(error, /secret/);
    }
  });

  it("https から http へは、許しても移らない", async () => {
    for (const to of ["http://api.example.com/", "http://b.test/", "data:text/plain,x"]) {
      const { sent, error } = await run({ cross: true }, [302, to]);
      assert.equal(sent.length, 1);
      assert.match(error, /https でない宛先/);
    }
    const upgraded = await run({ cross: true, url: "http://a.test/" }, [301, "https://a.test/"]);
    assert.equal(upgraded.status, "succeeded");
  });

  it("許したときも、決めた宛先の外へは移らない", async () => {
    const outside = await run({ cross: true, http: listed }, [302, "https://evil.test/"]);
    assert.equal(outside.sent.length, 1);
    assert.match(outside.error, /許可していない宛先/);
    assert.equal((await run({ cross: true, http: listed }, [302, TO])).status, "succeeded");
  });

  it("宛先を絞らなくても、回り続けるリダイレクトと読めない移り先は失敗にする", async () => {
    const loop = Array.from({ length: 10 }, (): [number, string] => [302, "/a"]);
    const looped = await run({}, ...loop);
    assert.equal(looped.sent.length, 6);
    assert.match(looped.error, /5 回を超えた/);
    assert.match((await run({}, [302, "https://"])).error, /リダイレクト先の URL を読めない/);
    const login = await run({}, [302, "https://user:k4-secret@api.example.com/"]);
    assert.equal(login.sent.length, 1);
    assert.match(login.error, /認証情報の入った URL へのリダイレクトは追わない/);
    assert.doesNotMatch(login.error, /secret/);
    assert.match((await run({ url: "nowhere" })).error, /url を URL として読めない/);
  });
});
