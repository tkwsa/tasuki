import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { sign } from "hono/jwt";
import { accessVerifier } from "../apps/cloudflare/src/access.ts";
import type { D1, D1Statement, StudioEnv } from "../apps/cloudflare/src/platform.ts";
import { createStudio } from "../apps/cloudflare/src/studio.ts";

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
});
