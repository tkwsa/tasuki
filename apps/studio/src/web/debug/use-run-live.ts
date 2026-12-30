import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useEffect, useRef, useState } from "react";
import type { StudioApi } from "../api-client.ts";
import type { Result } from "../result.ts";
import { IDLE, type LiveRun } from "./live-run.ts";
import { runLive } from "./run-live.ts";
import type { TestRunRequest } from "./stream-run.ts";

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
    return controller.signal.aborted ? null : result;
  }
  function stop(): void {
    running.current?.abort();
  }
  return { live, setLive, runLive: run, stop };
}
