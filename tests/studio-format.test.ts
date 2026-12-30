import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NEW_ROW,
  readCondition,
  withOperator,
  writeCondition,
} from "../apps/studio/src/web/edit/condition-form.ts";
import { brokenReferences } from "../apps/studio/src/web/edit/references.ts";
import { variablesAt } from "../apps/studio/src/web/edit/variables.ts";
import { rawStep, setStepField, setStepType } from "../apps/studio/src/web/edit/yaml-fields.ts";
import {
  duplicateStep,
  insertStep,
  moveStep,
  removeStep,
} from "../apps/studio/src/web/edit/yaml-ops.ts";
import { parseWorkflow, type Workflow } from "../packages/core/src/workflow/schema.ts";

/** 書き出しの既定とは違う書き方（字下げなしの列・詰めた 1 行書き・続く空行・折り返し・桁をそろえたコメント） */
const HAND_WRITTEN = `# 手で書いた定義
id: flow
name:   Flow      # 名前


trigger: {type: command, command: /flow}


steps:
# 取ってくる
- id: fetch
  type: http
  url: 'https://example.com'     # 引用符


- id: ask
  type: llm
  prompt: >-
    長い依頼を
    折り返して書く


    段落も分ける
- id: post
  type: slack.post
  if: {value: "{{ steps.ask.text }}", exists: true}
  text: done   # 最後
`;

/** next のうち、source に無い行 */
function newLines(source: string, next: string): string[] {
  const old = source.split("\n");
  return next.split("\n").filter((line) => !old.includes(line));
}

function workflowOf(source: string): Workflow {
  const result = parseWorkflow(source);
  assert.ok(result.ok, JSON.stringify(result));
  return result.workflow;
}

describe("書式を保つ書き戻し", () => {
  it("項目を 1 つ変えても、変えた行のほかは 1 文字も変わらない", () => {
    const next = setStepField(HAND_WRITTEN, "steps.0", "url", "https://example.org");
    assert.equal(
      next,
      HAND_WRITTEN.replace("'https://example.com'     #", "'https://example.org' #"),
    );
    const cond = setStepField(HAND_WRITTEN, "steps.2", "if", {
      value: "{{ steps.ask.text }}",
      exists: false,
    });
    assert.equal(cond, HAND_WRITTEN.replace("exists: true", "exists: false"));
  });

  it("足す・消す・複製・種類の変更でも、ほかの行はそのまま残る", () => {
    const added = insertStep(HAND_WRITTEN, "steps", 1, { id: "w", type: "wait", seconds: 1 });
    assert.deepEqual(newLines(HAND_WRITTEN, added?.source ?? ""), [
      "- id: w",
      "  type: wait",
      "  seconds: 1",
    ]);
    assert.equal(removeStep(added?.source ?? "", "steps.1"), HAND_WRITTEN);
    const removed = removeStep(HAND_WRITTEN, "steps.2") ?? "";
    assert.ok(HAND_WRITTEN.startsWith(removed), removed);
    const copied = duplicateStep(HAND_WRITTEN, "steps.2", () => "post-2");
    assert.deepEqual(newLines(HAND_WRITTEN, copied?.source ?? "").slice(0, 1), ["- id: post-2"]);
    const typed = setStepType(HAND_WRITTEN, "steps.2", { type: "wait", seconds: 1 }) ?? "";
    assert.deepEqual(newLines(HAND_WRITTEN, typed), ["  type: wait", "  seconds: 1"]);
    for (const next of [added?.source, copied?.source, typed]) {
      assert.match(next ?? "", /name: {3}Flow {6}# 名前\n\n\ntrigger: \{type/);
      assert.match(next ?? "", /長い依頼を\n {4}折り返して書く/);
    }
  });

  it("並べ替えでも、動かした範囲の外はそのまま残り、中身は変わらない", () => {
    const moved = moveStep(HAND_WRITTEN, "steps.2", 1)?.source ?? "";
    assert.ok(moved.startsWith(HAND_WRITTEN.slice(0, HAND_WRITTEN.indexOf("- id: ask") - 2)));
    const [fetch, ask, post] = workflowOf(HAND_WRITTEN).steps;
    assert.deepEqual(workflowOf(moved).steps, [fetch, post, ask]);
  });

  it("末尾に改行が無い文書や CRLF でない空の行があっても壊さない", () => {
    const source = HAND_WRITTEN.trimEnd();
    const next = insertStep(source, "steps", 9, { id: "w", type: "wait", seconds: 1 });
    assert.equal(workflowOf(next?.source ?? "").steps.length, 4);
    assert.match(next?.source ?? "", /# 最後\n- id: w/);
  });

  it("条件の 1 つを消しても、ほかの条件のコメントは残る", () => {
    const source = `id: a
name: A
trigger: { type: command, command: /a }
steps:
  - id: only
    type: filter
    condition:
      all:
        # 一つ目
        - value: a
          equals: a
        # 二つ目
        - value: b
          equals: b
        # 三つ目
        - value: c # しー
          equals: c
`;
    const next = setStepField(source, "steps.0", "condition", {
      all: [
        { value: "a", equals: "a" },
        { value: "c", equals: "d" },
      ],
    });
    assert.match(next ?? "", /# 一つ目/);
    assert.match(next ?? "", /value: c/);
    assert.deepEqual(rawStep(next ?? "", "steps.0")?.condition, {
      all: [
        { value: "a", equals: "a" },
        { value: "c", equals: "d" },
      ],
    });
    const removed = setStepField(source, "steps.0", "condition", {
      all: [
        { value: "a", equals: "a" },
        { value: "c", equals: "c" },
      ],
    });
    assert.match(removed ?? "", /# 三つ目\n {8}- value: c # しー/);
    assert.doesNotMatch(removed ?? "", /二つ目/);
  });
});

describe("書き戻しで中身を変えない", () => {
  const head = "id: a\nname: A\ntrigger: { type: command, command: /a }\n";

  it("4 字下げで、空白から始まる複数行の文字列があっても変えない", () => {
    const source = `${head}steps:
    - id: one
      type: template
      text: |4
            字下げした行
          次の行
    - id: two
      type: http
      url: https://example.com
`;
    const next = setStepField(source, "steps.1", "url", "https://example.org") ?? "";
    assert.equal(next, source.replace("example.com", "example.org"));
    const spaced = setStepField(source, "steps.1", "body", "  a\nb") ?? "";
    assert.equal(rawStep(spaced, "steps.1")?.body, "  a\nb");
    assert.deepEqual(rawStep(spaced, "steps.0"), rawStep(source, "steps.0"));
  });

  it("\\n を含む長い文字列や末尾のカンマがあっても、ほかの行はそのまま残す", () => {
    const source = `${head}steps:
- id: one
  type: slack.post
  text: "*{{ trigger.text }}* の件です。\\n詳しくは {{ trigger.user }} に聞いてください"


- {id: two, type: set, values: {list: [a, b,],}}
- id: three
  type: wait
  seconds: 1   # 待つ
`;
    const next = setStepField(source, "steps.2", "seconds", 2) ?? "";
    assert.equal(next, source.replace("seconds: 1   #", "seconds: 2 #"));
  });

  it("アンカーで共有している値は画面から変えず、参照先が消える操作もしない", () => {
    const source = `${head}steps:
  - { id: one, type: template, text: x, if: &cond { value: a, equals: a } }
  - { id: two, type: template, text: y, if: *cond }
`;
    assert.equal(setStepField(source, "steps.0", "if", { value: "a", equals: "b" }), null);
    assert.equal(removeStep(source, "steps.0"), null);
    // 参照している側だけを変えるのはよい
    const next = setStepField(source, "steps.1", "if", { value: "a", equals: "b" }) ?? "";
    assert.deepEqual(rawStep(next, "steps.0")?.if, { value: "a", equals: "a" });
    assert.deepEqual(rawStep(next, "steps.1")?.if, { value: "a", equals: "b" });
  });

  it("数値のキーを重ねて書かない", () => {
    const source = `${head}steps:
  - id: one
    type: set
    values:
      1: a # いち
      b: c
`;
    const next = setStepField(source, "steps.0", "values", { 1: "a", b: "d" });
    assert.equal(next, source.replace("b: c", "b: d"));
  });

  it("比べ方を先に書いた条件でも、途中を消したときにコメントがずれない", () => {
    const source = `${head}steps:
  - id: one
    type: filter
    condition:
      all:
        - equals: a # 一
          value: a
        - equals: b # 二
          value: b
        - equals: c # 三
          value: c
`;
    const next = setStepField(source, "steps.0", "condition", {
      all: [
        { value: "a", equals: "a" },
        { value: "c", equals: "c" },
      ],
    });
    assert.equal(next, source.replace("        - equals: b # 二\n          value: b\n", ""));
  });
});

describe("条件のフォーム", () => {
  it("書いてある条件を読み、同じ形で書き戻す", () => {
    for (const raw of [
      { value: "a", equals: "b" },
      { value: "a", gt: 3 },
      { all: [{ value: "a", exists: false }] },
      { any: [NEW_ROW].map(({ value }) => ({ value, matches: "x" })) },
    ]) {
      const form = readCondition(raw);
      assert.ok(form !== null);
      assert.deepEqual(writeCondition(form), raw);
    }
  });

  it("フォームで表せない形は読まない", () => {
    for (const raw of [undefined, "x", {}, { all: [] }, { value: "a" }, { value: "a", gt: "3" }]) {
      assert.equal(readCondition(raw), null);
    }
    assert.equal(readCondition({ value: "a", gt: 1, lt: 3 }), null);
    assert.equal(readCondition({ all: [{ value: "a", equals: "b" }], any: [] }), null);
    assert.equal(readCondition({ value: "a", constructor: "x" }), null);
  });

  it("比べ方を変えたら、相手の値を使える形にする", () => {
    const row = { value: "a", operator: "equals", operand: "12" } as const;
    assert.equal(withOperator(row, "gt").operand, 12);
    assert.equal(withOperator({ ...row, operand: "x" }, "gt").operand, 0);
    assert.equal(withOperator({ ...row, operand: "" }, "lt").operand, 0);
    assert.equal(withOperator(row, "exists").operand, true);
    assert.equal(withOperator(NEW_ROW, "equals").operand, "");
    assert.equal(withOperator(NEW_ROW, "matches").operand, ".");
    assert.equal(withOperator({ ...row, operand: "*障害*" }, "matches").operand, "\\*障害\\*");
    assert.equal(withOperator({ ...row, operator: "gt", operand: 3 }, "contains").operand, "3");
  });
});

describe("切れた参照", () => {
  const source = `id: a
name: A
trigger: { type: command, command: /a }
steps:
  - { id: first, type: template, text: "{{ trigger.text }} {{ env.X }}" }
  - id: each
    type: loop
    items: "{{ steps.first }}"
    steps:
      - { id: one, type: template, text: "{{ item.name }} {{ index }} {{ steps.first }}" }
      - { id: two, type: template, text: "{{ steps.one | json }}" }
  - id: last
    type: set
    values: { a: ["{{ steps.each.0.one }}"] }
onError:
  - { id: tell, type: slack.post, text: "{{ error.message }} {{ steps.last.a }}" }
`;
  const problems = (text: string) =>
    brokenReferences(workflowOf(text)).map((item) => [item.path, item.reference, item.problem]);

  it("引ける参照だけなら何も出さない", () => {
    assert.deepEqual(problems(source), []);
  });

  it("id を変える・並べ替える・消すと、引けなくなった所を出す", () => {
    const renamed = setStepField(source, "steps.0", "id", "zero") ?? "";
    assert.deepEqual(problems(renamed), [
      ["steps.1", "steps.first", "missing"],
      ["steps.1.steps.0", "steps.first", "missing"],
    ]);
    const moved = moveStep(source, "steps.0", 2)?.source ?? "";
    assert.deepEqual(problems(moved)[0], ["steps.0", "steps.first", "later"]);
    assert.deepEqual(problems(removeStep(source, "steps.2") ?? ""), [
      ["onError.0", "steps.last.a", "missing"],
    ]);
  });

  it("場所が違うと引けない値と、名前の間違いを理由ごとに分ける", () => {
    const wrong = (path: string, text: string) =>
      problems(setStepField(source, path, "text", text) ?? "").map((item) => item[2]);
    assert.deepEqual(wrong("steps.0", "{{ item }}"), ["noItem"]);
    assert.deepEqual(wrong("steps.0", "{{ error.message }}"), ["noError"]);
    assert.deepEqual(wrong("steps.0", "{{ steps.first }}"), ["self"]);
    assert.deepEqual(wrong("steps.0", "{{ step.first }}"), ["name"]);
    assert.deepEqual(wrong("steps.0", "{{ steps.one }}"), ["inLoop"]);
    assert.deepEqual(wrong("steps.0", "{{ steps.tell }}"), ["later"]);
    assert.deepEqual(wrong("steps.1.steps.0", "{{ steps.two }}"), ["later"]);
    assert.deepEqual(wrong("steps.1.steps.0", "{{ steps.each }}"), ["self"]);
    assert.deepEqual(wrong("onError.0", "{{ steps.one }}"), ["inLoop"]);
  });

  it("描画されない所（matches の正規表現・model）は調べない", () => {
    const next = setStepField(source, "steps.0", "if", { value: "a", matches: "{{ name }}" }) ?? "";
    assert.deepEqual(problems(next), []);
    const other = setStepField(source, "steps.0", "if", { value: "a", equals: "{{ name }}" }) ?? "";
    assert.deepEqual(problems(other), [["steps.0", "name", "name"]]);
  });

  it("メニューに出す値は、どのステップでも引ける", () => {
    const withLoop = `${source}  - id: more
    type: loop
    items: "{{ steps.first }}"
    steps:
      - { id: inner, type: template, text: x }
`;
    const workflow = workflowOf(withLoop);
    assert.ok(variablesAt(workflow, "onError.1.steps.0", null).includes("item"));
    for (const path of [
      "steps.0",
      "steps.1.steps.1",
      "steps.2",
      "onError.0",
      "onError.1.steps.0",
    ]) {
      const text = variablesAt(workflow, path, null)
        .map((name) => `{{ ${name} }}`)
        .join(" ");
      const key = path === "steps.2" ? "values" : "text";
      const next = setStepField(withLoop, path, key, key === "text" ? text : { a: text }) ?? "";
      assert.deepEqual(problems(next), [], path);
    }
  });
});
