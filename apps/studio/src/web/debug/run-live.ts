import type { RunEvent, RunResult } from "@tasuki/core/workflow/engine.ts";
import type { Dispatch, SetStateAction } from "react";
import type { StudioApi } from "../api-client.ts";
import type { Result } from "../result.ts";
import { applyEvent, type LiveRun, STARTED } from "./live-run.ts";
import type { TestRunRequest } from "./stream-run.ts";

/** テスト実行し、途中経過を live に流す。終わったら running を下ろす */
export async function runLive(
  api: StudioApi,
  request: TestRunRequest,
  setLive: Dispatch<SetStateAction<LiveRun>>,
  signal: AbortSignal,
): Promise<Result<RunResult>> {
  setLive(STARTED);
  // LLM の文字は細かく届くので、画面の 1 コマぶんまとめて当てる（届くたびにグラフを描き直さない）
  let pending: { event: RunEvent; at: number }[] = [];
  let frame: number | null = null;
  function flush(): void {
    const events = pending;
    pending = [];
    frame = null;
    setLive(function next(current) {
      return events.reduce(function apply(live, { event, at }) {
        return applyEvent(live, event, at);
      }, current);
    });
  }
  try {
    return await api.testRun(
      request,
      function onEvent(event) {
        pending.push({ event, at: Date.now() });
        frame ??= requestAnimationFrame(flush);
      },
      signal,
    );
  } finally {
    // 失敗しても「実行中」のまま残さない
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
    flush();
    setLive(function stop(current) {
      return { ...current, running: false };
    });
  }
}
