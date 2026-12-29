import assert from "node:assert/strict";
import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { once } from "node:events";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { sign } from "hono/jwt";
import { freePort, withServer } from "./smoke-helpers.ts";

const EXAMPLE = join(
  import.meta.dirname,
  "..",
  "..",
  "cloudflare",
  "wrangler.studio.example.jsonc",
);
const AUD = "smoke-aud";

/** 画面の Worker を動かす設定を置く。Access の代わりに、手元のサーバーが鍵を配る */
async function writeConfig(dir: string, teamDomain: string): Promise<void> {
  const example = await readFile(EXAMPLE, "utf8");
  // ID を外すと、受け口の Worker と同じ手元の D1 を見る
  const config = example.replace(/, "database_id": "[^"]*"/, "");
  assert.notEqual(config, example);
  await writeFile(join(dir, "wrangler.studio.jsonc"), config);
  await appendFile(join(dir, ".dev.vars"), `ACCESS_TEAM_DOMAIN=${teamDomain}\nACCESS_AUD=${AUD}\n`);
}

/** ログインしていなければ何も返さず、していれば受け口の Worker が残した履歴を見られることを確かめる */
export async function checkStudio(dir: string, port: number, runs: number): Promise<void> {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = function (key: KeyObject) {
    return { ...key.export({ format: "jwk" }), kid: "smoke", alg: "RS256" };
  };
  const certs = createServer(function (_request, response) {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ keys: [jwk(publicKey)] }));
  }).listen(await freePort(), "127.0.0.1");
  await once(certs, "listening");
  const address = certs.address();
  assert(address !== null && typeof address === "object");
  const teamDomain = `http://127.0.0.1:${address.port}`;
  try {
    await writeConfig(dir, teamDomain);
    const exp = Math.floor(Date.now() / 1000) + 600;
    const token = await sign({ iss: teamDomain, aud: [AUD], exp }, jwk(privateKey), "RS256");
    const headers = { "cf-access-jwt-assertion": token };
    const base = `http://127.0.0.1:${port}`;
    await withServer(dir, "studio", base, async function () {
      for (const path of ["/", "/studio/studio.js", "/api/runs"]) {
        assert.equal((await fetch(base + path)).status, 403, path);
        assert.equal((await fetch(base + path, { headers })).status, 200, path);
      }
      const list = (await (await fetch(`${base}/api/runs`, { headers })).json()) as {
        workflowVersion?: string;
      }[];
      assert.equal(list.length, runs);
      for (const run of list) {
        assert.match(run.workflowVersion ?? "", /^[0-9a-f]{40}$/);
      }
    });
  } finally {
    certs.close();
  }
}
