import { useMedia } from "@tasuki/studio/web/media.ts";
import { useState } from "react";

/** デモの説明。スマホでは 1 行で始め、試し方は押したときに出す。× で消せる（再読み込みで戻る） */
export function DemoBanner() {
  // 横向きのスマホは幅があっても低いので、高さも見る
  const compact = useMedia("(max-width: 720px), (max-height: 600px)");
  const [guide, setGuide] = useState(!compact);
  const [closed, setClosed] = useState(false);
  if (closed) {
    return null;
  }
  return (
    <aside className="demo-banner" aria-label="About this demo">
      <span>
        <strong>Demo</strong>
        {compact
          ? ": all simulated"
          : ": runs entirely in your browser. Slack posts, HTTP calls and LLM replies are simulated, and edits are lost on reload."}
      </span>
      <a href="/">About</a>
      <button
        type="button"
        aria-expanded={guide}
        onClick={function toggleGuide() {
          setGuide(!guide);
        }}
      >
        How to try it
      </button>
      <button
        type="button"
        className="demo-close"
        aria-label="Close the demo note"
        onClick={function close() {
          setClosed(true);
        }}
      >
        ×
      </button>
      {guide && compact ? (
        <p className="demo-note">
          Slack posts, HTTP calls and LLM replies are simulated, and edits are lost on reload.
        </p>
      ) : null}
      {guide ? (
        <ol className="demo-guide">
          <li>Press ▶ Test run to run this workflow, from the LLM to the Slack message</li>
          <li>Click a step to see its input and output</li>
          <li>Change a setting and run it again</li>
        </ol>
      ) : null}
    </aside>
  );
}
