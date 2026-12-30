import type { WorkflowStep } from "cloudflare:workers";
import { type Durable, UnknownOutcomeError } from "@tasuki/core/workflow/engine.ts";
import { MAX_SAVED_BYTES, savedSize } from "./saved-size.ts";
import { RUN_ONCE } from "./step-config.ts";
import { type StepStarts, stepMark } from "./step-starts.ts";

type Saved<T> = { value: T } | { notRun: string } | { tooLarge: number };

const UNKNOWN =
  "途中で切れたので、済んだか分からない。二重にならないよう、自動ではやり直さない。相手側を確かめる";

/**
 * Workflows の step に結果を残す。Workflows は instance が落ちると最初から動かし直し、終わった step は残した値を返す。
 * 動いている途中の step をもう一度呼ばないとは書かれていないので、呼ぶ前に自分で印を残して見分ける
 */
export function durableSteps(step: WorkflowStep, starts: StepStarts): Durable {
  async function work<T>(name: string, run: () => Promise<T>): Promise<string> {
    function save(saved: Saved<T>): string {
      return JSON.stringify(saved);
    }
    let first: boolean;
    try {
      first = (await starts.mark(stepMark(name))).first;
    } catch (error) {
      return save({
        notRun: `始める印を残せなかったので、動かさなかった: ${(error as Error).message}`,
      });
    }
    if (!first) {
      throw new UnknownOutcomeError(UNKNOWN);
    }
    const text = save({ value: await run() });
    const size = savedSize(text);
    return size > MAX_SAVED_BYTES ? save({ tooLarge: size }) : text;
  }
  return {
    async once<T>(name: string, run: () => Promise<T>): Promise<T> {
      let text: string;
      try {
        text = await step.do(`step:${name}`, RUN_ONCE, function () {
          return work(name, run);
        });
      } catch (error) {
        // 動かした結果は失敗でも値で返るので、ここに来るのは途中で切れたときだけ
        const { message } = error as Error;
        throw new UnknownOutcomeError(message === UNKNOWN ? UNKNOWN : `${UNKNOWN}（${message}）`);
      }
      const saved = JSON.parse(text) as Saved<T>;
      if ("value" in saved) {
        return saved.value;
      }
      throw new Error(
        "notRun" in saved
          ? saved.notRun
          : `呼び出しは終わったが、結果が大きすぎて残せない（${saved.tooLarge} バイト、上限 ${MAX_SAVED_BYTES}）`,
      );
    },
    sleep(name, ms) {
      return step.sleep(`wait:${name}`, ms);
    },
  };
}
