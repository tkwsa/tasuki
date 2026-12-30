/** 定義の版の文言 */
export type VersionMessages = {
  version: string;
  /** 動かさなかった実行の、積んだときの版 */
  queuedVersion: string;
  versionHint: string;
  /** 版を残していなかったころの実行 */
  versionUnknown: string;
  /** 今開いている定義と、実行の版が違うとき */
  otherVersion: (run: string, current: string) => string;
  otherVersionMark: string;
  /** 編集中の定義が、実行したときの定義と違うとき */
  editedSinceRun: string;
  editedWhileRunning: string;
};

export const VERSION_MESSAGES: Record<"ja" | "en", VersionMessages> = {
  ja: {
    version: "版",
    queuedVersion: "受けたときの版",
    versionHint:
      "定義の中身から決まる値。git log --find-object=<版> で、この定義が入ったコミットを探せる",
    versionUnknown: "版の記録なし",
    otherVersion(run, current) {
      return `今の定義（${current}）とは別の版（${run}）で動いた実行。グラフには重ねない。`;
    },
    otherVersionMark: "別の版",
    editedSinceRun:
      "今の定義とは違う定義で動いた、古い結果。グラフには重ねない。今の定義の結果を見るには、もう一度テスト実行する。",
    editedWhileRunning: "書き換える前の定義で動いている。途中経過は今のグラフに重ねない。",
  },
  en: {
    version: "version",
    queuedVersion: "version when received",
    versionHint:
      "Determined by the definition's content. git log --find-object=<version> finds the commits that contain it",
    versionUnknown: "version not recorded",
    otherVersion(run, current) {
      return `This run used another version (${run}) than the current definition (${current}), so it isn't shown on the graph.`;
    },
    otherVersionMark: "other version",
    editedSinceRun:
      "Out of date: this run used a different definition, so it isn't shown on the graph. Run a test again to see results for the current one.",
    editedWhileRunning:
      "Running the definition from before your edit, so its progress isn't shown on the graph.",
  },
};
