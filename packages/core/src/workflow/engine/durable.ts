import type { Step, Workflow } from "../schema.ts";

/** 外を呼び始めたあと、済んだかどうか分からなくなった。失敗とも成功とも扱わず、自動ではやり直さない */
export class UnknownOutcomeError extends Error {}

/** 相手が断ったと分かっている失敗（届いたか分からない失敗と区別する） */
export class RejectedError extends Error {}

/**
 * プロセスが落ちても残る、実行の置き場所。実行環境ごとに用意する。
 * 途中で切れた実行は最初から動かし直され、済んだところは残した結果で通り過ぎる
 */
export type Durable = {
  /**
   * name の結果が残っていればそれを返し、無ければ work を 1 回だけ動かして結果を残す。
   * 前に動かし始めたのに結果が無ければ、動かさずに UnknownOutcomeError を投げる。
   * 動かさなかったと分かっていれば、ふつうの Error を投げる
   */
  once: <T>(name: string, work: () => Promise<T>) => Promise<T>;
  /** 途中で切れても、最初に決めた時刻まで待つ */
  sleep: (name: string, ms: number) => Promise<void>;
};

/**
 * 結果を残すステップ。外を呼ぶものと、動かすたびに値が変わるもの。
 * ほか（template・set・filter・list・fail）は、残した結果から同じ値を計算し直せるので残さない
 */
const SAVED = new Set<Step["type"]>(["http", "llm", "slack.post", "datetime"]);

export function isSaved(step: Step): boolean {
  return SAVED.has(step.type);
}

/** 人の返事を待つので、結果を残しながら動かさないといけないか */
export function needsDurable(workflow: Workflow): boolean {
  return workflow.steps.some(function (step) {
    return step.type === "approval";
  });
}

/** 途中から再開できる形か。loop・workflow・onError はまだ扱わない */
export function isResumable(workflow: Workflow): boolean {
  return (
    workflow.onError === undefined &&
    workflow.steps.every(function (step) {
      return step.type !== "loop" && step.type !== "workflow";
    })
  );
}
