import type { BrokenReference } from "./edit/references.ts";
import { CONDITION_MESSAGES, type ConditionMessages } from "./messages-condition.ts";

/** 切れた参照・実行できない理由の文言 */
export type CheckMessages = ConditionMessages & {
  brokenCount: (count: number) => string;
  broken: (reference: BrokenReference) => string;
  /** 定義が読めないあいだ、フォームの代わりに出す */
  fixToEdit: string;
  /** 定義が読めないあいだ、テスト実行のボタンに添える */
  fixToRun: string;
  /** 画面からの操作を YAML に書き戻せなかった */
  editFailed: string;
  stop: string;
  /** 下の段の入力のタブ。狭い画面で出す短い名前 */
  testInputShort: string;
  stopped: string;
  noRuns: string;
  /** まだ実行していないとき、試し方を添える */
  tryRun: string;
  stepOutcome: string;
};

export const CHECK_MESSAGES: Record<"ja" | "en", CheckMessages> = {
  ja: {
    ...CONDITION_MESSAGES.ja,
    brokenCount(count) {
      return `引けない値 ${count} 件`;
    },
    broken({ reference, problem }) {
      const reasons = {
        missing: "そのステップが無い",
        later: "このステップより前に動かない",
        self: "自分の出力は引けない",
        inLoop: "loop の中の出力は、その loop の外から直接引けない",
        noItem: "loop の中でだけ引ける",
        noError: "onError の中でだけ引ける",
        name: "引ける名前ではない",
      };
      return `{{ ${reference} }} は空になる: ${reasons[problem]}`;
    },
    fixToEdit: "定義にエラーがあるので、ここでは変えられない。YAML を直すか、↶ で元に戻す",
    fixToRun: "定義のエラーを直すと実行できる",
    editFailed: "ここからは変えられない書き方（& や * など）がある。YAML を直接直す",
    stop: "止める",
    testInputShort: "入力",
    stopped: "テスト実行を止めた",
    noRuns: "まだ実行していない",
    tryRun: "まだ実行していない。上の「▶ テスト実行」を押すと、ここに結果が出る",
    stepOutcome: "この実行での結果",
  },
  en: {
    ...CONDITION_MESSAGES.en,
    brokenCount(count) {
      return `Unreadable values: ${count}`;
    },
    broken({ reference, problem }) {
      const reasons = {
        missing: "there is no such step",
        later: "that step doesn't run before this one",
        self: "a step can't read its own output",
        inLoop: "outputs inside a loop can't be read directly from outside it",
        noItem: "only available inside a loop",
        noError: "only available in onError",
        name: "not a name that can be read",
      };
      return `{{ ${reference} }} will be empty: ${reasons[problem]}`;
    },
    fixToEdit:
      "The definition has errors, so it can't be changed here. Fix the YAML, or undo with ↶",
    fixToRun: "Fix the errors in the definition to run it",
    editFailed:
      "The YAML uses anchors (& and *) or similar that can't be changed from here. Edit the YAML directly",
    stop: "Stop",
    testInputShort: "Input",
    stopped: "Test run stopped",
    noRuns: "No runs yet",
    tryRun: "No runs yet. Press ▶ Test run above to see the result here",
    stepOutcome: "Result in this run",
  },
};
