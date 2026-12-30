/** 種類ごとの絵（24x24 の線画）。種類を色だけで見分けなくて済むようにする */
const PATHS: Record<string, string> = {
  // トリガー
  command: "M4 5h16v14H4z M8 10l3 2-3 2 M13 15h3",
  message: "M4 5h16v11H10l-5 4v-4H4z",
  mention:
    "M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.5 6.9",
  schedule: "M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4 M12 13v3h2.5",
  webhook: "M13 3L5 14h6l-1 7 9-11h-6z",
  // ステップ
  http: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c5 5 5 13 0 18 M12 3c-5 5-5 13 0 18",
  llm: "M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z M19 16v5 M16.500 18.500h5",
  "slack.post": "M9 4L7 20 M17 4l-2 16 M4 9h16 M4 15h16",
  template: "M5 5h14 M12 5v14 M9 19h6",
  set: "M5 9h14 M5 15h14",
  list: "M9 6h11 M9 12h11 M9 18h11 M4.500 6h.01 M4.500 12h.01 M4.500 18h.01",
  datetime: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
  wait: "M7 3h10 M7 21h10 M8 3c0 5 8 5 8 9s-8 4-8 9 M16 3c0 5-8 5-8 9s8 4 8 9",
  filter: "M4 5h16l-6 8v6l-4-2v-4z",
  approval: "M4 5h16v11h-9l-5 4v-4H4z M8.500 10.500l2.500 2.500 4.500-5",
  fail: "M8 3h8l5 5v8l-5 5H8l-5-5V8z M9 9l6 6 M15 9l-6 6",
  workflow: "M4 4h6v5H4z M14 15h6v5h-6z M7 9v8.500h7",
  loop: "M17 3l3 3-3 3 M20 6H8a4 4 0 0 0-4 4v1 M7 21l-3-3 3-3 M4 18h12a4 4 0 0 0 4-4v-1",
  onError: "M12 4l9 16H3z M12 10v4 M12 17h.01",
};

/** 色分けの組。値を作るだけのものは地味にし、外へ出るものと流れを変えるものを目立たせる */
const TONES: Record<string, string> = {
  http: "external",
  "slack.post": "external",
  workflow: "external",
  llm: "ai",
  filter: "flow",
  loop: "flow",
  wait: "flow",
  approval: "flow",
  fail: "flow",
  onError: "flow",
};

export function NodeIcon({ type }: { type: string }) {
  return (
    <span className="node-icon" data-tone={TONES[type] ?? "value"}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={PATHS[type] ?? PATHS.set} />
      </svg>
    </span>
  );
}
