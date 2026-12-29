import type { RunEvent, RunResult } from "@tasuki/core/workflow/engine.ts";
import type { JsonObject, JsonValue } from "@tasuki/core/workflow/schema.ts";
import { type Fetch, type Result, sendRequest } from "../result.ts";
import { readSse } from "./sse.ts";

/** テスト実行の依頼。pins と until はデバッグ用 */
export type TestRunRequest = {
  id: string | null;
  source: string;
  payload: JsonObject | null;
  pins?: Record<string, JsonValue>;
  until?: string;
  /** 外部（http・llm）を呼ばずに動かす */
  simulate: boolean;
};

/** 途中経過を受け取りながらテスト実行し、最後の結果を返す */
export async function streamRun(
  send: Fetch,
  path: string,
  request: TestRunRequest,
  onEvent: (event: RunEvent) => void,
  signal?: AbortSignal,
): Promise<Result<RunResult>> {
  const sent = await sendRequest(send, path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...request, stream: true }),
    ...(signal === undefined ? {} : { signal }),
  });
  if (!sent.ok) {
    return sent;
  }
  let run: RunResult | null = null;
  let failed: string | null = null;
  try {
    await readSse(sent.response, function onMessage(event, data) {
      if (event === "event") {
        onEvent(JSON.parse(data) as RunEvent);
      } else if (event === "result") {
        run = JSON.parse(data) as RunResult;
      } else if (event === "error") {
        failed = data;
      }
    });
  } catch {
    // 途中で切れた（サーバーの再起動など）ときは、下で通信の失敗として扱う
  }
  if (failed !== null) {
    return { ok: false, status: 500, errors: [failed] };
  }
  // 結果が届かなかったときは、通信の失敗として扱う
  return run === null ? { ok: false, status: 0, errors: [] } : { ok: true, value: run };
}
