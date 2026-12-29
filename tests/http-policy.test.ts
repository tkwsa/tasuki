import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type HttpPolicy,
  parseAllowedHosts,
} from "../packages/core/src/workflow/engine/http-policy.ts";
import { runWorkflow } from "../packages/core/src/workflow/engine.ts";
import { httpPolicyEnv, webhookEnv, workflowEnv } from "../packages/core/src/workflow-env.ts";
import { fakeDeps, load } from "./helpers.ts";

type Sent = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** 1 つの http ステップを、決めた応答を順に返す fetch で動かす */
const run = async (step: string, http: HttpPolicy, responses: Response[] = []) => {
  const sent: Sent[] = [];
  const send = (async (url: string, init: RequestInit) => {
    const { method = "GET", body } = init;
    sent.push({ url, method, headers: init.headers as Record<string, string>, body });
    return responses.shift() ?? Response.json({ ok: true });
  }) as typeof fetch;
  const result = await runWorkflow(
    load(`  - id: get\n    type: http\n${step}`),
    { url: "http://169.254.169.254/latest" },
    { mode: "live", source: "ui" },
    { ...fakeDeps(), fetch: send, http },
  );
  return { sent, result, error: result.error?.message ?? "" };
};
const url = (value: string) => `    url: "${value}"\n`;
const redirect = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });

describe("http ステップの宛先", () => {
  const allowedHosts = parseAllowedHosts(
    "api.example.com, *.example.org, http://internal:8080, http://[::1]:9000",
  );

  it("設定した宛先にだけ送る（プロトコルとポートも見る）", async () => {
    for (const ok of [
      "https://api.example.com/x",
      "https://API.example.com:443/x",
      "https://a.b.example.org",
      "http://internal:8080/x",
      "http://[::1]:9000",
    ]) {
      assert.equal((await run(url(ok), { allowedHosts })).result.status, "succeeded", ok);
    }
    for (const ng of [
      "http://api.example.com/x",
      "https://api.example.com:8443",
      "https://api.example.com.evil.test",
      "https://api.example.com@evil.test",
      "https://evilexample.org",
      "https://example.org",
      "http://internal",
      "http://2130706433",
      "{{ trigger.url }}",
      "data:text/plain,x",
    ]) {
      const { sent, error } = await run(url(ng), { allowedHosts });
      assert.deepEqual(sent, [], ng);
      assert.match(error, /許可していない宛先/, ng);
    }
  });

  it("設定しなければ、宛先を絞らない", async () => {
    const { sent } = await run(url("http://anywhere.test/x"), {});
    assert.deepEqual(
      sent.map((request) => request.url),
      ["http://anywhere.test/x"],
    );
  });

  it("リダイレクト先も確かめ、許可していない宛先へは追わない", async () => {
    const first = url("https://api.example.com/a");
    const blocked = await run(first, { allowedHosts }, [redirect("http://169.254.169.254/")]);
    assert.equal(blocked.sent.length, 1);
    assert.match(blocked.error, /許可していない宛先（http:\/\/169\.254\.169\.254）/);
    const followed = await run(first, { allowedHosts }, [redirect("/b", 307)]);
    assert.deepEqual(
      followed.sent.map((request) => request.url),
      ["https://api.example.com/a", "https://api.example.com/b"],
    );
    // UTF-8 のまま届いた Location（ヘッダーは 1 バイト 1 文字で読まれる）
    const raw = Buffer.from("/あ").toString("latin1");
    const utf8 = await run(first, { allowedHosts }, [redirect(raw)]);
    assert.equal(utf8.sent[1]?.url, "https://api.example.com/%E3%81%82");
    const loop = Array.from({ length: 10 }, () => redirect("/a"));
    const looped = await run(first, { allowedHosts }, loop);
    assert.equal(looped.sent.length, 6);
    assert.match(looped.error, /5 回を超えた/);
  });

  it("別のオリジンへ移るときは認証のヘッダーを外し、POST の 302 は GET にする", async () => {
    const step = `${url("https://api.example.com/a")}    method: POST
    headers: { Authorization: secret, Host: api.example.com, Content-Type: text/plain, X-Id: "1" }
    body: hi
`;
    const { sent } = await run(step, { allowedHosts }, [redirect("https://a.example.org/")]);
    assert.deepEqual(sent[1], {
      url: "https://a.example.org/",
      method: "GET",
      headers: { "X-Id": "1" },
      body: undefined,
    });
    const kept = await run(step, { allowedHosts }, [redirect("/b", 307)]);
    assert.deepEqual({ ...kept.sent[1], url: "" }, { ...kept.sent[0], url: "" });
  });

  it("書き間違いは起動を止める", (t) => {
    for (const raw of ["https://a.test/path", "a.test,", "ftp://a.test", "*", "a b", "u@a.test"]) {
      assert.throws(() => parseAllowedHosts(raw), /許可する宛先を読めない/, raw);
    }
    t.after(() => {
      delete process.env.HTTP_ALLOWED_HOSTS;
      delete process.env.HTTP_MAX_RESPONSE_BYTES;
    });
    assert.deepEqual(httpPolicyEnv(), {});
    process.env.HTTP_ALLOWED_HOSTS = "a.test";
    process.env.HTTP_MAX_RESPONSE_BYTES = "10";
    const { allowedHosts: hosts, maxResponseBytes } = httpPolicyEnv();
    assert.deepEqual([hosts?.[0]?.host, maxResponseBytes], ["a.test", 10]);
  });
});

describe("http ステップの応答", () => {
  it("上限を超えたら読むのをやめて失敗にし、送った内容は結果に残す", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1000));
      },
    });
    const { error, result } = await run(url("https://a.test"), { maxResponseBytes: 5000 }, [
      new Response(endless),
    ]);
    assert.match(error, /5000 バイトを超えた/);
    assert.ok(pulled < 20);
    assert.equal(result.steps[0]?.input?.url, "https://a.test");
  });

  it("分かれて届いた文字を壊さず、空の応答も読める", async () => {
    const bytes = new TextEncoder().encode("あい");
    const split = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 2));
        controller.enqueue(bytes.slice(2));
        controller.close();
      },
    });
    const text = await run(url("https://a.test"), {}, [new Response(split)]);
    assert.deepEqual(text.result.steps[0]?.output, { status: 200, ok: true, body: "あい" });
    const empty = await run(url("https://a.test"), {}, [new Response(null, { status: 204 })]);
    assert.deepEqual(empty.result.steps[0]?.output, { status: 204, ok: true, body: "" });
  });
});

describe("Webhook の鍵", () => {
  it("WEBHOOK_SECRET_ は署名の確かめにだけ使い、テンプレートからは引けない", () => {
    const env = { WEBHOOK_SECRET_GITHUB: "a", WF_TOKEN: "b", SLACK_BOT_TOKEN: "c" };
    assert.deepEqual(workflowEnv(env), { WF_TOKEN: "b" });
    assert.deepEqual(webhookEnv(env), { WF_TOKEN: "b", WEBHOOK_SECRET_GITHUB: "a" });
  });
});
