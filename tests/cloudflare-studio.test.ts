import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { sign } from "hono/jwt";
import { accessVerifier } from "../apps/cloudflare/src/access.ts";
import type { D1, D1Statement, StudioEnv } from "../apps/cloudflare/src/platform.ts";
import { createStudio } from "../apps/cloudflare/src/studio.ts";
import { createApiClient } from "../apps/studio/src/web/api-client.ts";
import { loadRoute } from "../apps/studio/src/web/load-route.ts";
import { MESSAGES } from "../apps/studio/src/web/messages.ts";

const TEAM = "https://team.cloudflareaccess.com";
const AUD = "aud-tag";

const createKey = (kid: string) => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = (key: typeof publicKey) => ({ ...key.export({ format: "jwk" }), kid, alg: "RS256" });
  return { publicJwk: jwk(publicKey), privateJwk: jwk(privateKey) };
};
const key = createKey("k1");
const other = createKey("k1");

const token = (claims: object = {}, signer = key) =>
  sign(
    {
      iss: TEAM,
      aud: [AUD],
      email: "me@example.com",
      exp: Math.floor(Date.now() / 1000) + 60,
      ...claims,
    },
    signer.privateJwk,
    "RS256",
  );

const statement: D1Statement = {
  bind: () => statement,
  all: async () => ({ results: [{ result: JSON.stringify({ id: "r1", workflowId: "daily" }) }] }),
};
const DB: D1 = { prepare: () => statement, batch: async () => [] };

const yaml = `id: daily
name: Daily
trigger: { type: schedule, cron: "0 9 * * 1-5", timezone: Asia/Tokyo, channel: C1 }
steps:
  - id: s
    type: template
    text: x
`;

const setup = (overrides: Partial<StudioEnv> = {}) => {
  const requested: string[] = [];
  const send = async (input: string | URL | Request) => {
    requested.push(String(input));
    return Response.json({ keys: [key.publicJwk] });
  };
  const env: StudioEnv = {
    DB,
    ASSETS: { fetch: async () => new Response("asset") },
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    ...overrides,
  };
  const studio = createStudio({ daily: yaml }, send);
  const open = (path: string, jwt?: string, init: RequestInit = {}) =>
    studio.fetch(
      new Request(`https://studio.example${path}`, {
        ...init,
        headers: { ...init.headers, ...(jwt ? { "cf-access-jwt-assertion": jwt } : {}) },
      }),
      env,
    );
  return { open, requested, send };
};

describe("Cloudflare の画面", () => {
  it("ログインしていなければ、画面・ファイル・API のどれも返さない", async (t) => {
    t.mock.method(console, "warn", () => undefined);
    const { open } = setup();
    const past = Math.floor(Date.now() / 1000) - 60;
    const bad = [
      undefined,
      "broken",
      await token({ aud: ["other"] }),
      await token({ iss: "https://evil.cloudflareaccess.com" }),
      await token({ exp: past }),
      await token({}, other),
      await sign({ iss: TEAM, aud: [AUD] }, "secret", "HS256"),
    ];
    for (const jwt of bad) {
      for (const path of ["/", "/studio/studio.js", "/api/runs"]) {
        assert.equal((await open(path, jwt)).status, 403);
      }
      for (const [method, path] of [
        ["POST", "/api/workflows"],
        ["PUT", "/api/workflows/daily"],
        ["POST", "/api/test"],
      ] as const) {
        const response = await open(path, jwt, { method, body: "{}" });
        assert.equal(await response.text(), await (await open("/", jwt)).text());
        assert.equal(response.status, 403);
      }
    }
  });

  it("Access の設定が無いか読めなければ、正しい JWT でも開かない", async (t) => {
    t.mock.method(console, "error", () => undefined);
    for (const env of [{ ACCESS_AUD: "" }, { ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com" }]) {
      assert.equal((await setup(env).open("/", await token())).status, 503);
    }
  });

  it("ログインしていれば、定義と履歴を見られる", async () => {
    const { open, requested } = setup();
    const jwt = await token();
    assert.match(await (await open("/", jwt)).text(), /\/studio\/studio\.js/);
    assert.equal(await (await open("/studio/studio.js", jwt)).text(), "asset");
    const state = await (await open("/api/state", jwt)).json();
    assert.deepEqual(
      [state.readOnly, state.canTest, state.slackConnected, state.jobs[0].workflowId],
      [true, false, null, "daily"],
    );
    assert.equal((await (await open("/api/workflows/daily", jwt)).json()).source, yaml);
    assert.equal((await (await open("/api/runs", jwt)).json())[0].id, "r1");
    // 鍵は 1 回だけ取る
    assert.deepEqual(requested, [`${TEAM}/cdn-cgi/access/certs`]);
  });

  it("ログインしていても、編集とテスト実行はできない", async () => {
    const { open } = setup();
    const jwt = await token();
    const write = (method: string, path: string) =>
      open(path, jwt, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "daily", source: yaml }),
      });
    assert.equal((await write("POST", "/api/workflows")).status, 403);
    assert.equal((await write("PUT", "/api/workflows/daily")).status, 403);
    assert.equal((await write("POST", "/api/test")).status, 403);
    // 途中経過を流す形でも、模擬の実行でも同じ。ほかのメソッドは受け口が無い
    for (const extra of [{ stream: true }, { simulate: true }]) {
      const body = JSON.stringify({ id: "daily", ...extra });
      const headers = { "content-type": "application/json" };
      assert.equal((await open("/api/test", jwt, { method: "POST", headers, body })).status, 403);
    }
    assert.equal((await write("PATCH", "/api/workflows/daily")).status, 404);
    assert.equal((await write("DELETE", "/api/workflows/daily")).status, 404);
  });

  it("鍵が替わったら取り直すが、知らない鍵が続いても取りに行きすぎない", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const next = createKey("k2");
    let keys = [key.publicJwk];
    let count = 0;
    const verify = accessVerifier(TEAM, AUD, async () => {
      count += 1;
      return Response.json({ keys });
    });
    await verify(await token());
    await assert.rejects(verify(await token({}, next)));
    assert.equal(count, 1);
    keys = [next.publicJwk];
    t.mock.timers.tick(11_000);
    await verify(await token({}, next));
    assert.equal(count, 2);
  });

  it("鍵を取れない間は手元の鍵で見せ、鍵が無ければログインしていないのとは分けて断る", async (t) => {
    t.mock.method(console, "error", () => undefined);
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    let body: object | null = { keys: [key.publicJwk] };
    let count = 0;
    const verify = accessVerifier(TEAM, AUD, async () => {
      count += 1;
      return body === null ? new Response("", { status: 500 }) : Response.json(body);
    });
    const jwt = await token({ exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600 });
    await verify(jwt);
    for (const broken of [null, {}]) {
      body = broken;
      t.mock.timers.tick(2 * 3600_000);
      await verify(jwt);
      await verify(jwt);
    }
    assert.equal(count, 3);
    t.mock.timers.tick(24 * 3600_000);
    await assert.rejects(verify(jwt), { name: "AccessKeysError" });
    body = { keys: [key.publicJwk] };
    t.mock.timers.tick(11_000);
    await verify(jwt);
  });
});

describe("画面で読めなかったとき", () => {
  const load = (status: number) =>
    loadRoute(
      createApiClient(async () => Response.json({}, { status })),
      MESSAGES.ja,
      { kind: "workflow", id: "a" },
    );

  it("無いのと、読めなかったのを分ける", async (t) => {
    Object.assign(globalThis, { location: { origin: "http://localhost" } });
    t.after(() => Reflect.deleteProperty(globalThis, "location"));
    assert.equal((await load(404)).kind, "missing");
    assert.equal((await load(403)).kind, "failed");
  });
});
