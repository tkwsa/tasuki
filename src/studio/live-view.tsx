import { useEffect, useState } from "react";
import type { RunResult } from "../workflow/engine.ts";
import type { LiveRun } from "./debug/live-run.ts";
import type { Messages } from "./messages.ts";

type Props = { t: Messages; live: LiveRun; run: RunResult | null };

const TICK_MS = 100;

/** 終わった llm ステップのトークン数（最後の実行の結果から） */
function usageOf(
  run: RunResult | null,
  id: string,
): { inputTokens: number; outputTokens: number } | null {
  const output = run?.steps.find(function (step) {
    return step.id === id;
  })?.output;
  const usage =
    typeof output === "object" && output !== null && !Array.isArray(output)
      ? output.usage
      : undefined;
  if (typeof usage !== "object" || usage === null || Array.isArray(usage)) {
    return null;
  }
  const { inputTokens, outputTokens } = usage;
  return typeof inputTokens === "number" && typeof outputTokens === "number"
    ? { inputTokens, outputTokens }
    : null;
}

/** テスト実行で流れてきた LLM の返答。経過時間と（終わったら）トークン数も出す */
export function LiveView({ t, live, run }: Props) {
  const [now, setNow] = useState(Date.now());
  useEffect(
    function tick() {
      if (!live.running) {
        return;
      }
      const timer = setInterval(function update() {
        setNow(Date.now());
      }, TICK_MS);
      return function stop() {
        clearInterval(timer);
      };
    },
    [live.running],
  );
  const entries = Object.entries(live.texts);
  if (entries.length === 0) {
    return live.running ? <p className="muted live-running">{t.liveTitle}</p> : null;
  }
  return (
    <section className="live-view">
      {entries.map(function renderText([id, entry]) {
        const seconds = ((entry.endedAt ?? now) - entry.startedAt) / 1000;
        const usage = entry.endedAt === undefined || live.running ? null : usageOf(run, id);
        return (
          <article key={id} className="live-text">
            <header>
              <strong>{id}</strong>
              <span className="muted">{t.llmReply}</span>
              <span className="muted">{t.elapsed(Math.max(0, seconds))}</span>
              {usage === null ? null : (
                <span className="muted">{t.tokens(usage.inputTokens, usage.outputTokens)}</span>
              )}
            </header>
            <pre>{entry.text}</pre>
          </article>
        );
      })}
    </section>
  );
}
