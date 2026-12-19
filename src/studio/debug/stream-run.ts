import type { RunEvent, RunResult } from "../../workflow/engine.ts";
import type { JsonObject, JsonValue } from "../../workflow/schema.ts";
import type { Fetch, Result } from "../result.ts";
import { readSse } from "./sse.ts";

/** テスト実行の依頼。pins と until はデバッグ用 */
export type TestRunRequest = {
  id: string | null;
  source: string;
  payload: JsonObject | null;
  pins?: Record<string, JsonValue>;
  until?: string;
};

/** 途中経過を受け取りながらテスト実行し、最後の結果を返す */
export async function streamRun(
  send: Fetch,
  path: string,
  request: TestRunRequest,
  onEvent: (event: RunEvent) => void,
): Promise<Result<RunResult>> {
  let response: Response;
  try {
    response = await send(
      new Request(new URL(path, location.origin), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...request, stream: true }),
      }),
    );
  } catch {
    return { ok: false, status: 0, errors: [] };
  }
  if (!response.ok) {
    const json = (await response.json().catch(function () {
      return null;
    })) as { errors?: string[] } | null;
    return { ok: false, status: response.status, errors: json?.errors ?? [] };
  }
  let run: RunResult | null = null;
  await readSse(response, function onMessage(event, data) {
    if (event === "event") {
      onEvent(JSON.parse(data) as RunEvent);
    } else if (event === "result") {
      run = JSON.parse(data) as RunResult;
    }
  });
  // 途中で切れて結果が届かなかったときは、通信の失敗として扱う
  return run === null ? { ok: false, status: 0, errors: [] } : { ok: true, value: run };
}
