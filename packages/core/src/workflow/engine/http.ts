import type { JsonObject, JsonValue, LeafStep } from "../schema.ts";
import { render } from "../template.ts";
import { assertAllowed } from "./http-policy.ts";
import { sendAllowed } from "./http-redirect.ts";
import { type Runtime, StepError, type StepOutcome } from "./runtime.ts";

const DEFAULT_HTTP_TIMEOUT_MS = 10_000;

/** 応答の大きさの上限。メモリと実行履歴を守る（圧縮された応答は、展開したあとの大きさで数える） */
const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

async function readText(response: Response, maxBytes: number): Promise<string> {
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(
        `応答（HTTP ${response.status}）が ${maxBytes} バイトを超えた（HTTP_MAX_RESPONSE_BYTES で変えられる）`,
      );
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function readBody(response: Response, maxBytes: number): Promise<JsonValue> {
  const text = await readText(response, maxBytes);
  if (!(response.headers.get("content-type") ?? "").includes("json")) {
    return text;
  }
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

type HttpStep = Extract<LeafStep, { type: "http" }>;

export async function runHttp(
  step: HttpStep,
  context: JsonObject,
  { deps, signal }: Runtime,
): Promise<StepOutcome> {
  const url = render(step.url, context);
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(step.headers ?? {})) {
    headers[key] = render(value, context);
  }
  const body = step.body === undefined ? undefined : render(step.body, context);
  const input: JsonObject = { method: step.method, url, headers };
  if (body !== undefined) {
    input.body = body;
  }
  const { allowedHosts, maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES } = deps.http ?? {};
  // 書き込みや通知になりうるリクエストは、試しに動かすときには送らない。模擬の実行では何も送らない
  const skipWrite = deps.dryRunWrites && step.method !== "GET" && !step.sendInTest;
  if (deps.simulate || skipWrite) {
    // 送らなくても宛先は確かめ、本番で断られることに気づけるようにする（模擬の値で URL にならないものは見送る）
    if (allowedHosts !== undefined && URL.canParse(url)) {
      try {
        assertAllowed(new URL(url), allowedHosts);
      } catch (caught) {
        throw new StepError((caught as Error).message, input);
      }
    }
    return { input, output: { status: null, ok: true, body: null, dryRun: true } };
  }

  const timeout = AbortSignal.timeout(deps.httpTimeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS);
  const until = signal === undefined ? timeout : AbortSignal.any([timeout, signal]);
  const request = { method: step.method, headers, body };
  let output: JsonObject & { ok: boolean };
  try {
    const { fetch: send } = deps;
    const response =
      allowedHosts === undefined
        ? await send(url, { ...request, signal: until })
        : await sendAllowed(send, url, request, until, allowedHosts);
    const { status, ok } = response;
    output = { status, ok, body: await readBody(response, maxResponseBytes) };
  } catch (caught) {
    throw new StepError((caught as Error).message, input);
  }
  if (!output.ok) {
    throw new StepError(`HTTP ${output.status}`, input, output);
  }
  return { input, output };
}
