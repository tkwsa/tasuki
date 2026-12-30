// LP の /demo で動く Studio。API はブラウザの中の Hono に送り、外には何も出さない
import "@xyflow/react/dist/style.css";
import "@tasuki/studio/web/styles/studio.css";
import { createApiClient } from "@tasuki/studio/web/api-client.ts";
import { mountStudio } from "@tasuki/studio/web/mount.tsx";
import { routeHref } from "@tasuki/studio/web/route.ts";
import { createDemoApp } from "./app.ts";

/** ビルド時に workflows/*.yaml から埋め込む（id → YAML） */
declare const DEMO_WORKFLOWS: Record<string, string>;

const { app } = await createDemoApp(DEMO_WORKFLOWS);

const banner = (
  <div className="demo-banner">
    <strong>Demo</strong> &mdash; running entirely in your browser. Slack posts, HTTP calls and LLM
    replies are simulated, and edits are lost on reload.
    <a href="/">About tasuki</a>
    <ol className="demo-guide">
      <li>Press ▶ Test run to run this workflow, from the LLM to the Slack message</li>
      <li>Click a step to see its input and output</li>
      <li>Change a setting and run it again</li>
    </ol>
  </div>
);

// 場所の指定が無ければ、LLM と Slack の両方を使う見本を開いておく（実行はしない）
if (location.hash === "") {
  history.replaceState(null, "", routeHref({ kind: "workflow", id: "github-incidents" }));
}

document.querySelector(".demo-loading")?.remove();
mountStudio(
  createApiClient(function send(request) {
    return app.fetch(request);
  }),
  banner,
);
