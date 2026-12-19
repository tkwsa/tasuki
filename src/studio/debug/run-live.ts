import type { Dispatch, SetStateAction } from "react";
import type { RunResult } from "../../workflow/engine.ts";
import type { StudioApi } from "../api-client.ts";
import type { Result } from "../result.ts";
import { applyEvent, type LiveRun, startLive } from "./live-run.ts";
import type { TestRunRequest } from "./stream-run.ts";

/** テスト実行し、途中経過を live に流す。終わったら running を下ろす */
export async function runLive(
  api: StudioApi,
  request: TestRunRequest,
  setLive: Dispatch<SetStateAction<LiveRun>>,
): Promise<Result<RunResult>> {
  setLive(startLive());
  const result = await api.testRun(request, function onEvent(event) {
    setLive(function next(current) {
      return applyEvent(current, event, Date.now());
    });
  });
  setLive(function stop(current) {
    return { ...current, running: false };
  });
  return result;
}
