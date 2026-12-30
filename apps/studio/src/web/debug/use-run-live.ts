import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useEffect, useRef, useState } from "react";
import type { StudioApi } from "../api-client.ts";
import type { Result } from "../result.ts";
import { IDLE, type LiveRun } from "./live-run.ts";
import { runLive } from "./run-live.ts";
import type { TestRunRequest } from "./stream-run.ts";

const RECORD_DELAY_MS = 500;

/** テスト実行と、その途中経過。画面を離れたら接続を切り、サーバーでの実行も止める */
export function useRunLive(api: StudioApi) {
  const [live, setLive] = useState<LiveRun>(IDLE);
  const running = useRef<AbortController | null>(null);
  useEffect(function abortOnLeave() {
    return function leave() {
      running.current?.abort();
    };
  }, []);
  /** 途中で止めたら null */
  async function run(request: TestRunRequest): Promise<Result<RunResult> | null> {
    const controller = new AbortController();
    running.current = controller;
    const result = await runLive(api, request, setLive, controller.signal);
    if (!controller.signal.aborted) {
      return result;
    }
    // 止めた実行をサーバーが履歴に残すのを待つ（すぐに履歴を読むと、まだ載っていない）
    await new Promise(function (done) {
      setTimeout(done, RECORD_DELAY_MS);
    });
    return null;
  }
  function stop(): void {
    running.current?.abort();
  }
  return { live, setLive, runLive: run, stop };
}
