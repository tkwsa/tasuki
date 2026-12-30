import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toDiagnostics } from "../apps/studio/src/web/diagnostics.ts";
import { draftReducer, initDraft } from "../apps/studio/src/web/draft.ts";
import { buildGraph } from "../apps/studio/src/web/graph-model.ts";
import { initialViewport } from "../apps/studio/src/web/initial-viewport.ts";
import { MESSAGES } from "../apps/studio/src/web/messages.ts";
import { parseRoute, routeHref } from "../apps/studio/src/web/route.ts";
import { outcomeAt, runStatuses } from "../apps/studio/src/web/run-status.ts";
import { yamlLines } from "../apps/studio/src/web/yaml-lines.ts";
import type { RunResult, StepResult } from "../packages/core/src/workflow/engine.ts";
import { parseWorkflow, type Workflow } from "../packages/core/src/workflow/schema.ts";

const t = MESSAGES.ja;

const source = `id: flow
name: Flow
trigger:
  type: command
  command: /flow
steps:
  - id: fetch
    type: http
    method: GET
    url: https://example.com
  - id: each
    type: loop
    items: "{{ steps.fetch.body }}"
    steps:
      - id: say
        type: template
        text: "{{ item }}"
onError:
  - id: alert
    type: slack.post
    channel: C1
    text: failed
`;

const parse = (text: string): Workflow => {
  const parsed = parseWorkflow(text);
  assert.ok(parsed.ok, JSON.stringify(parsed));
  return parsed.workflow;
};

const step = (id: string, status: StepResult["status"], extra: Partial<StepResult> = {}) =>
  ({ id, type: "template", status, durationMs: 0, ...extra }) as StepResult;

describe("yamlLines", () => {
  it("トリガー・ステップ・loop の中・onError の行を返す", () => {
    const lines = yamlLines(source);
    assert.equal(lines.get("trigger"), 4);
    assert.equal(lines.get("steps.0"), 7);
    assert.equal(lines.get("steps.1"), 11);
    assert.equal(lines.get("steps.1.steps.0"), 15);
    assert.equal(lines.get("onError.0"), 19);
  });

  it("構文エラーがあっても読めたところまで返す", () => {
    const lines = yamlLines(`${source}  - : [\n`);
    assert.equal(lines.get("steps.0"), 7);
  });
});

describe("buildGraph", () => {
  it("トリガーから縦につなぎ、loop は中のステップを持つ入れ物、onError は右の列にする", () => {
    const graph = buildGraph(t, parse(source));
    const ids = graph.nodes.map((node) => node.id);
    assert.deepEqual(ids, [
      "trigger",
      "steps.0",
      "steps.1",
      "steps.1.steps.0",
      "onError",
      "onError.0",
    ]);
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    assert.equal(byId.get("steps.1")?.kind, "group");
    assert.equal(byId.get("steps.1.steps.0")?.parent, "steps.1");
    assert.equal(byId.get("onError.0")?.parent, "onError");
    assert.ok((byId.get("onError")?.x ?? 0) > (byId.get("steps.0")?.x ?? 0));
    // 親は子を収める大きさにする
    const loop = byId.get("steps.1");
    const inner = byId.get("steps.1.steps.0");
    assert.ok(loop && inner && inner.y + inner.height <= loop.height);
    assert.deepEqual(
      graph.edges.map((edge) => edge.id),
      ["steps.0->steps.1", "trigger->steps.0"],
    );
    assert.equal(byId.get("trigger")?.title, "コマンド /flow");
  });
});

describe("グラフの流れの見せ方", () => {
  const flow = parse(`id: flow
name: Flow
trigger: { type: command, command: /flow }
steps:
  - { id: maybe, type: template, text: x, if: { value: a, equals: b } }
  - { id: only, type: filter, condition: { value: a, equals: b } }
  - id: each
    type: loop
    items: "{{ trigger.list }}"
    steps:
      - { id: big, type: filter, condition: { value: a, equals: b } }
      - { id: say, type: template, text: x }
`);
  const graph = buildGraph(t, flow);
  const find = (id: string) => {
    const node = graph.nodes.find((item) => item.id === id);
    assert.ok(node);
    return node;
  };

  it("if は条件として、filter と loop は起きることの説明を付けて出す", () => {
    assert.match(find("steps.0").condition ?? "", /^a .* b$/);
    assert.equal(find("steps.0").hint, undefined);
    assert.equal(find("steps.1").condition, undefined);
    assert.equal(find("steps.1").hint, t.filterStops);
    // loop の中の filter が止めるのは、その要素だけ
    assert.equal(find("steps.2.steps.0").hint, t.filterStopsItem);
    assert.equal(find("steps.2").hint, t.loopHint);
    const labels = graph.edges.filter((edge) => edge.label !== undefined).map((edge) => edge.id);
    assert.deepEqual(labels.sort(), ["steps.1->steps.2", "steps.2.steps.0->steps.2.steps.1"]);
  });

  it("幅の違うノードも中心をそろえる", () => {
    const centers = ["trigger", "steps.0", "steps.2"].map((id) => find(id).x + find(id).width / 2);
    assert.deepEqual(new Set(centers).size, 1);
  });

  it("入りきるなら全体を中央に、入らなければ縮めずに上端から出す", () => {
    const tall = initialViewport(graph, 500, 400);
    assert.ok(tall.zoom >= 0.85);
    assert.equal(tall.y, 24);
    const roomy = initialViewport(graph, 2000, 3000);
    assert.equal(roomy.zoom, 1);
    assert.ok(roomy.y > 24);
    // 高さが少し足りないだけなら、読める範囲で縮めて全体を入れる
    const bottom = Math.max(
      ...graph.nodes
        .filter((node) => node.parent === undefined)
        .map((node) => node.y + node.height),
    );
    const snug = initialViewport(graph, 2000, bottom * 0.9 + 48);
    assert.ok(Math.abs(snug.zoom - 0.9) < 0.001);
    // onError の列まで入らない幅なら、steps の列を中央に出す
    const lane = buildGraph(t, parse(source));
    const narrow = initialViewport(lane, 390, 300);
    const group = lane.nodes.find((node) => node.id === "steps.1");
    assert.ok(group && narrow.x + (group.x + group.width) * narrow.zoom <= 390);
  });
});

describe("runStatuses", () => {
  it("結果をノードの状態にし、loop の中はどこかで失敗していれば failed", () => {
    const run = {
      steps: [
        step("fetch", "succeeded"),
        step("each", "failed", {
          iterations: [
            { index: 0, item: 1, steps: [step("say", "succeeded")] },
            { index: 1, item: 2, steps: [step("say", "failed")] },
          ],
        }),
      ],
      onError: [step("alert", "succeeded")],
    } as RunResult;
    const statuses = runStatuses(parse(source), run);
    assert.equal(statuses.get("steps.0"), "succeeded");
    assert.equal(statuses.get("steps.1"), "failed");
    assert.equal(statuses.get("steps.1.steps.0"), "failed");
    assert.equal(statuses.get("onError.0"), "succeeded");
  });
});

describe("outcomeAt", () => {
  it("選んだステップの結果を返し、loop の中は失敗した回を優先する", () => {
    const parsed = parseWorkflow(`id: a
name: A
trigger: { type: command, command: /a }
steps:
  - { id: first, type: template, text: x }
  - id: each
    type: loop
    items: "{{ trigger.items }}"
    steps:
      - { id: inner, type: template, text: x }
onError:
  - { id: tell, type: fail, message: x }
`);
    assert.ok(parsed.ok);
    const step = (id: string, status: "succeeded" | "failed") => ({
      id,
      type: "template" as const,
      status,
      durationMs: 1,
    });
    const run = {
      steps: [
        step("first", "succeeded"),
        {
          ...step("each", "failed"),
          iterations: [
            { index: 0, item: 1, steps: [step("inner", "succeeded")] },
            { index: 1, item: 2, steps: [step("inner", "failed")] },
          ],
        },
      ],
    } as unknown as RunResult;
    const at = (path: string) => outcomeAt(parsed.workflow, run, path);
    assert.equal(at("steps.0")?.step.id, "first");
    assert.deepEqual(
      [at("steps.1.steps.0")?.step.status, at("steps.1.steps.0")?.index],
      ["failed", 1],
    );
    assert.equal(at("onError.0"), null);
    assert.equal(at("trigger"), null);
  });
});

describe("toDiagnostics", () => {
  it("検証エラーは path の一番近い行、構文エラーは文中の行に付ける", () => {
    const diagnostics = toDiagnostics(yamlLines(source), [
      "steps.1.steps.0.text: 文字列にする",
      "YAML の構文エラー: bad at line 3, column 1",
      "name が無い",
    ]);
    assert.deepEqual(
      diagnostics.map((item) => item.line),
      [15, 3, 1],
    );
  });
});

describe("draftReducer", () => {
  it("書きかけで読めないあいだも、最後に読めた定義を持つ", () => {
    const draft = initDraft(source);
    const broken = draftReducer(draft, { type: "edit", source: "id: [" });
    assert.equal(broken.parsed.ok, false);
    assert.equal(broken.lastValid?.id, "flow");
    assert.notEqual(broken.source, broken.saved);
    const saved = draftReducer(broken, { type: "saved", source: "id: [" });
    assert.equal(saved.saved, "id: [");
  });

  it("CRLF の定義は LF にそろえ、開いただけでは未保存にしない", () => {
    const draft = initDraft(source.replaceAll("\n", "\r\n"));
    assert.equal(draft.source, source);
    assert.equal(draft.saved, draft.source);
  });
});

describe("route", () => {
  it("ハッシュを場所にし、場所からハッシュを作る", () => {
    assert.deepEqual(parseRoute("#/workflows/hello"), { kind: "workflow", id: "hello" });
    assert.deepEqual(parseRoute("#/runs/r1"), { kind: "run", id: "r1" });
    assert.deepEqual(parseRoute("#/new"), { kind: "new" });
    assert.deepEqual(parseRoute(""), { kind: "home" });
    assert.deepEqual(parseRoute("#/workflows/"), { kind: "home" });
    assert.equal(routeHref({ kind: "workflow", id: "a b" }), "#/workflows/a%20b");
    // 壊れたパーセント表記でも落ちずに一覧へ
    assert.deepEqual(parseRoute("#/workflows/%"), { kind: "home" });
  });
});
