import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dropIndex } from "../apps/studio/src/web/drag-order.ts";
import { fromText, toText } from "../apps/studio/src/web/edit/field-value.ts";
import { newStep, uniqueId } from "../apps/studio/src/web/edit/new-step.ts";
import {
  STEP_FIELDS,
  LOOP_STEP_TYPES,
  STEP_TYPES,
} from "../apps/studio/src/web/edit/step-catalog.ts";
import { stepIds, variablesAt } from "../apps/studio/src/web/edit/variables.ts";
import { rawStep, setStepField, setStepType } from "../apps/studio/src/web/edit/yaml-fields.ts";
import {
  duplicateStep,
  insertStep,
  moveStep,
  removeStep,
} from "../apps/studio/src/web/edit/yaml-ops.ts";
import { toFlowNodes } from "../apps/studio/src/web/flow-elements.ts";
import { buildGraph } from "../apps/studio/src/web/graph-model.ts";
import { MESSAGES } from "../apps/studio/src/web/messages.ts";
import { parseWorkflow, type Workflow } from "../packages/core/src/workflow/schema.ts";

const source = `# 毎朝の通知
id: flow
name: Flow
trigger:
  type: command
  command: /flow
steps:
  # 取ってくる
  - id: fetch
    type: http
    url: "https://example.com" # 引用符もそのまま
  - id: each
    type: loop
    items: "{{ steps.fetch.body }}"
    steps:
      - id: say
        type: template
        text: "{{ item }}"
  - id: post
    type: slack.post
    text: done
`;

function parsed(text: string): Workflow {
  const result = parseWorkflow(text);
  assert.ok(result.ok, JSON.stringify(result));
  return result.workflow;
}

function ids(text: string): string[] {
  return parsed(text).steps.map(function (step) {
    return step.id;
  });
}

describe("YAML の書き換え", function () {
  it("触っていない所のコメントと引用符を残す", function () {
    const next = setStepField(source, "steps.2", "text", "finished");
    assert.ok(next !== null);
    assert.match(next, /# 毎朝の通知/);
    assert.match(next, /# 取ってくる/);
    assert.match(next, /url: "https:\/\/example.com" # 引用符もそのまま/);
    assert.match(next, /text: finished/);
  });

  it("足す・消す・複製する", function () {
    const added = insertStep(source, "steps", 1, newStep("wait", stepIds(parsed(source))));
    assert.equal(added?.path, "steps.1");
    assert.ok(added !== null);
    assert.deepEqual(ids(added.source), ["fetch", "wait", "each", "post"]);
    const removed = removeStep(added.source, "steps.0");
    assert.ok(removed !== null);
    assert.deepEqual(ids(removed), ["wait", "each", "post"]);
    const copied = duplicateStep(source, "steps.2", function () {
      return "post-2";
    });
    assert.equal(copied?.path, "steps.3");
    assert.deepEqual(ids(copied?.source ?? ""), ["fetch", "each", "post", "post-2"]);
  });

  it("同じ列の中で並べ替え、列の外へは移さない", function () {
    const down = moveStep(source, "steps.0", 1);
    assert.equal(down?.path, "steps.1");
    assert.deepEqual(ids(down?.source ?? ""), ["each", "fetch", "post"]);
    const up = moveStep(source, "steps.2", 0);
    assert.deepEqual(ids(up?.source ?? ""), ["post", "fetch", "each"]);
    assert.equal(moveStep(source, "steps.0", -1), null);
    assert.equal(moveStep(source, "steps.2", 3), null);
    assert.equal(moveStep(source, "steps.1", 1), null);
  });

  it("loop の中に足し、onError は無ければ作って空になれば消す", function () {
    const inside = insertStep(source, "steps.1.steps", 1, {
      id: "more",
      type: "template",
      text: "x",
    });
    assert.equal(inside?.path, "steps.1.steps.1");
    const appended = insertStep(source, "steps", 99, { id: "tail", type: "wait", seconds: 1 });
    assert.equal(appended?.path, "steps.3");
    const handler = insertStep(source, "onError", 0, { id: "alert", type: "fail", message: "x" });
    assert.ok(handler !== null);
    assert.equal(parsed(handler.source).onError?.[0]?.id, "alert");
    const cleared = removeStep(handler.source, "onError.0");
    assert.ok(cleared !== null);
    assert.doesNotMatch(cleared, /onError/);
  });

  it("壊れた YAML や無い path には何もしない", function () {
    assert.equal(setStepField("steps: [", "steps.0", "id", "x"), null);
    assert.equal(removeStep(source, "steps.9"), null);
    assert.equal(rawStep(source, "steps.9"), null);
    assert.deepEqual(rawStep(source, "steps.0"), {
      id: "fetch",
      type: "http",
      url: "https://example.com",
    });
  });

  it("種類を変えても id と if とそのコメントは残す", function () {
    const withIf = setStepField(source, "steps.2", "if", {
      value: "{{ trigger.text }}",
      exists: true,
    });
    const next = setStepType(
      `${withIf}`.replace("  - id: post", "  - id: post # 投稿"),
      "steps.2",
      {
        type: "wait",
        seconds: 1,
      },
    );
    assert.ok(next !== null);
    assert.match(next, /- id: post # 投稿/);
    assert.deepEqual(rawStep(next, "steps.2"), {
      id: "post",
      if: { value: "{{ trigger.text }}", exists: true },
      type: "wait",
      seconds: 1,
    });
  });

  it("loop を複製すると中のステップの id も付け直し、定義として正しいまま", function () {
    const taken = stepIds(parsed(source));
    const copied = duplicateStep(source, "steps.1", function (id) {
      const fresh = uniqueId(String(id), taken);
      taken.add(fresh);
      return fresh;
    });
    assert.ok(copied !== null);
    const result = parseWorkflow(copied.source);
    assert.ok(result.ok, JSON.stringify(result));
    assert.ok(stepIds(result.workflow).has("say-2"));
  });

  it("値を変えても行末のコメントと引用符の種類は残す", function () {
    const next = setStepField(source, "steps.0", "url", "https://example.org");
    assert.match(next ?? "", /url: "https:\/\/example.org" # 引用符もそのまま/);
  });

  it("項目を undefined にすると消す", function () {
    const next = setStepField(source, "steps.0", "url", undefined);
    assert.ok(next !== null);
    assert.equal(rawStep(next, "steps.0")?.url, undefined);
  });
});

describe("新しいステップ", function () {
  it("どの種類も、そのまま足して定義として正しい", function () {
    for (const type of STEP_TYPES) {
      const step = newStep(type, stepIds(parsed(source)));
      // approval は、loop のあるワークフローには書けない
      const base =
        type === "approval" ? "id: a\nname: a\ntrigger: { type: mention }\nsteps: []\n" : source;
      const inLoop = LOOP_STEP_TYPES.includes(type);
      const next = insertStep(base, inLoop ? "steps.1.steps" : "steps", 0, step);
      assert.ok(next !== null);
      const result = parseWorkflow(next.source);
      assert.ok(result.ok, `${type}: ${JSON.stringify(result)}`);
    }
  });

  it("id を重ねない", function () {
    assert.equal(uniqueId("post", new Set(["post", "post-2"])), "post-3");
    const loop = newStep("loop", new Set(["loop", "each-item"]));
    assert.equal(loop.id, "loop-2");
    assert.deepEqual((loop.steps as { id: string }[])[0]?.id, "each-item-2");
  });
});

describe("引ける値", function () {
  it("前のステップの出力と、loop の中なら item / index", function () {
    const workflow = parsed(source);
    assert.deepEqual(variablesAt(workflow, "steps.0", null), [
      "trigger.user",
      "trigger.channel",
      "trigger.command",
      "trigger.text",
    ]);
    const inner = variablesAt(workflow, "steps.1.steps.0", null);
    assert.ok(inner.includes("steps.fetch"));
    assert.ok(inner.includes("item"));
    assert.ok(!inner.includes("steps.say"));
    const last = variablesAt(workflow, "steps.2", null);
    assert.ok(last.includes("steps.each"));
    assert.ok(!last.includes("item"));
  });
});

describe("フォームの値", function () {
  it("空は項目を消すが、省けない文字列は空のまま書き、数値と JSON を読む", function () {
    assert.deepEqual(fromText({ key: "body", kind: "multiline" }, ""), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(fromText({ key: "body", kind: "multiline" }, " "), { ok: true, value: " " });
    const text = STEP_FIELDS.template[0];
    assert.ok(text !== undefined);
    assert.deepEqual(fromText(text, ""), { ok: true, value: "" });
    assert.deepEqual(fromText({ key: "limit", kind: "number" }, " "), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(fromText({ key: "limit", kind: "number" }, "3"), { ok: true, value: 3 });
    assert.deepEqual(fromText({ key: "add", kind: "json" }, '{"a":1}'), {
      ok: true,
      value: { a: 1 },
    });
    assert.deepEqual(fromText({ key: "add", kind: "json" }, "{"), { ok: false });
    const limit = { key: "gt", kind: "number", required: true } as const;
    assert.deepEqual(fromText(limit, "x"), { ok: false });
    assert.deepEqual(fromText(limit, ""), { ok: false });
    assert.deepEqual(fromText(limit, "0"), { ok: true, value: 0 });
    const pattern = { key: "matches", kind: "pattern", required: true } as const;
    assert.deepEqual(fromText(pattern, "*x"), { ok: false });
    assert.deepEqual(fromText(pattern, ""), { ok: false });
    assert.deepEqual(fromText(pattern, "^x"), { ok: true, value: "^x" });
    const condition = STEP_FIELDS.filter[0];
    assert.ok(condition !== undefined);
    assert.deepEqual(fromText(condition, ""), { ok: false });
    assert.equal(toText("json", { a: 1 }), '{\n  "a": 1\n}');
    assert.equal(toText("number", 2), "2");
  });
});

describe("編集できるグラフ", function () {
  const t = MESSAGES.ja;

  it("指で操作する画面では、＋ を残したままドラッグだけを止める", () => {
    const view = {
      t,
      statuses: new Map(),
      selected: null,
      onInsert() {},
      pinned: {},
      warnings: new Map(),
    };
    const graph = buildGraph(t, parsed(source), true);
    const mouse = toFlowNodes(graph, { ...view, draggable: true });
    const touch = toFlowNodes(graph, { ...view, draggable: false });
    assert.ok(mouse.some((node) => node.draggable));
    assert.ok(touch.every((node) => !node.draggable && node.data.onInsert !== undefined));
  });

  it("線に足す位置を持たせ、列の最後と onError に足す枠を置く", function () {
    const graph = buildGraph(t, parsed(source), true);
    const edge = graph.edges.find(function (item) {
      return item.target === "steps.1";
    });
    assert.deepEqual(edge?.insert, { seq: "steps", index: 1 });
    const adds = graph.nodes.filter(function (node) {
      return node.kind === "add";
    });
    assert.deepEqual(
      adds.map(function (node) {
        return node.insert;
      }),
      [
        { seq: "steps.1.steps", index: 1 },
        { seq: "steps", index: 3 },
        { seq: "onError", index: 0 },
      ],
    );
    assert.equal(
      buildGraph(t, parsed(source)).nodes.some(function (node) {
        return node.kind === "add";
      }),
      false,
    );
  });

  it("ドラッグで落とした高さから移し先を決める", function () {
    const graph = buildGraph(t, parsed(source));
    const post = graph.nodes.find(function (node) {
      return node.id === "steps.2";
    });
    assert.ok(post !== undefined);
    assert.equal(dropIndex(graph.nodes, "steps.0", post.y + post.height), 2);
    assert.equal(dropIndex(graph.nodes, "steps.2", -100), 0);
    assert.equal(dropIndex(graph.nodes, "steps.0", 0), null);
  });
});
