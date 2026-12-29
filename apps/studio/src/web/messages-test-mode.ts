/** テスト実行で外部を呼ぶかどうかの文言 */
export type TestModeMessages = {
  testMode: string;
  testModes: { simulate: string; external: string };
  /** 模擬の実行で何が起きるかの説明 */
  simulateNote: string;
  /** 実際に呼ぶテスト実行で何が起きるかの説明 */
  testRunNote: string;
  testRunNoteReadOnly: string;
  llmCost: { billed: string; maybe: string };
  /** 使える前の実行が無く、「このステップだけ試す」で前のステップも動くとき */
  runsBefore: string;
  /** 模擬の実行の結果に付ける印 */
  simulatedMark: string;
};

export const TEST_MODE_MESSAGES: Record<"ja" | "en", TestModeMessages> = {
  ja: {
    testMode: "テスト実行のしかた",
    testModes: { simulate: "外部を呼ばない", external: "実際に呼ぶ" },
    testRunNoteReadOnly:
      "テスト実行は保存されている定義で動かす。slack.post は投稿せず、投稿内容だけを表示する。wait は待たない。http は GET だけ送り、ほかは送らない（sendInTest: true のステップは送る）。送らなかった http の出力は中身が空なので、それを読む後ろのステップは本番と違う結果になりうる。llm は実際にリクエストする。",
    testRunNote:
      "テスト実行は保存前の定義で動かす。slack.post は投稿せず、投稿内容だけを表示する。wait は待たない。http は GET だけ送り、ほかは送らない（sendInTest: true のステップは送る）。送らなかった http の出力は中身が空なので、それを読む後ろのステップは本番と違う結果になりうる。llm は実際にリクエストする。",
    simulateNote:
      "外部を呼ばずに動かす。http は送らず、llm も呼ばない（料金はかからない）。slack.post は投稿せず、wait は待たない。http の出力は中身が空、llm の返答は決まった文になるので、それを読む後ろのステップは本番と違う結果になりうる。中身が要るステップは、出力を固定するか「実際に呼ぶ」に切り替える。",
    llmCost: {
      billed: "LLM の料金がかかる",
      maybe: "呼ぶ先のワークフローに llm があれば料金がかかる",
    },
    runsBefore:
      "最後の実行が無いか、外部を呼ばない実行だったので、「このステップだけ試す」でも前のステップが実際に動く。",
    simulatedMark: "外部を呼ばない実行",
  },
  en: {
    testMode: "Test run mode",
    testModes: { simulate: "No external calls", external: "Real calls" },
    testRunNoteReadOnly:
      "Test runs use the saved definition. slack.post shows the message instead of posting it, and wait doesn't wait. http sends only GET requests unless a step sets sendInTest: true; steps that read an unsent request get an empty result, so they may behave differently than in a live run. llm makes real requests.",
    testRunNote:
      "Test runs use the unsaved definition. slack.post shows the message instead of posting it, and wait doesn't wait. http sends only GET requests unless a step sets sendInTest: true; steps that read an unsent request get an empty result, so they may behave differently than in a live run. llm makes real requests.",
    simulateNote:
      "Nothing external is called. http isn't sent, llm isn't called (no charges), slack.post doesn't post, and wait doesn't wait. http outputs are empty and llm replies are a fixed text, so steps that read them may behave differently than in a live run. If a step needs real content, pin its output or switch to real calls.",
    llmCost: {
      billed: "LLM usage is billed",
      maybe: "Billed if a called workflow uses llm",
    },
    runsBefore:
      'There is no last run, or it made no external calls, so "Test this step" also really runs the steps before it.',
    simulatedMark: "No external calls",
  },
};
