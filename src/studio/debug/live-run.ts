import type { RunEvent, StepStatus } from "../../workflow/engine.ts";

/** 実行の途中のステップの状態。終わったものは結果の状態、動いているものは running か（wait なら）waiting */
export type LiveStatus = StepStatus | "running" | "waiting";

/** 流れてきた LLM の返答。endedAt はそのステップが終わった時刻 */
export type LiveText = { text: string; startedAt: number; endedAt?: number };

/** テスト実行の途中経過。running のあいだは結果がまだ無い */
export type LiveRun = {
  running: boolean;
  statuses: Record<string, LiveStatus>;
  texts: Record<string, LiveText>;
};

export const IDLE: LiveRun = { running: false, statuses: {}, texts: {} };

export function startLive(): LiveRun {
  return { running: true, statuses: {}, texts: {} };
}

/** 途中経過を 1 つ当てる。now はミリ秒の時刻 */
export function applyEvent(live: LiveRun, event: RunEvent, now: number): LiveRun {
  switch (event.type) {
    case "step-start": {
      const status = event.stepType === "wait" ? "waiting" : "running";
      const texts =
        event.stepType === "llm"
          ? { ...live.texts, [event.id]: { text: "", startedAt: now } }
          : live.texts;
      return { ...live, statuses: { ...live.statuses, [event.id]: status }, texts };
    }
    case "step-end": {
      const current = live.texts[event.id];
      const texts =
        current === undefined
          ? live.texts
          : { ...live.texts, [event.id]: { ...current, endedAt: now } };
      return { ...live, statuses: { ...live.statuses, [event.id]: event.status }, texts };
    }
    case "llm-text": {
      const current = live.texts[event.id] ?? { text: "", startedAt: now };
      const texts = { ...live.texts, [event.id]: { ...current, text: current.text + event.text } };
      return { ...live, texts };
    }
  }
}
