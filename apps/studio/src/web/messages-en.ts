import type { Messages } from "./messages.ts";
import { CHECK_MESSAGES } from "./messages-check.ts";
import { DEBUG_MESSAGES } from "./messages-debug.ts";
import { EDIT_MESSAGES } from "./messages-edit.ts";
import { GRAPH_MESSAGES } from "./messages-graph.ts";
import { TEST_MODE_MESSAGES } from "./messages-test-mode.ts";
import { VERSION_MESSAGES } from "./messages-version.ts";

/** 新規作成画面に最初から入れておく定義 */
const NEW_WORKFLOW_SOURCE = `id: my-workflow
name: New workflow
description: Reply to hello
trigger:
  type: message
  pattern: hello
steps:
  - id: reply
    type: slack.post
    text: "Hi <@{{ trigger.user }}>"
    thread: true
`;

export const en: Messages = {
  ...EDIT_MESSAGES.en,
  ...CHECK_MESSAGES.en,
  ...GRAPH_MESSAGES.en,
  ...DEBUG_MESSAGES.en,
  ...TEST_MODE_MESSAGES.en,
  ...VERSION_MESSAGES.en,
  lang: "en",
  dateLocale: "en-US",
  slackStatus(connected) {
    return `Slack: ${connected ? "connected" : "not connected (UI and test runs only)"}`;
  },
  command(command) {
    return `Command ${command}`;
  },
  message(pattern) {
    return `Message /${pattern}/`;
  },
  mention(pattern) {
    return pattern === undefined ? "Mention" : `Mention /${pattern}/`;
  },
  schedule(cron, timezone) {
    return `Schedule ${cron}${timezone === undefined ? "" : ` (${timezone})`}`;
  },
  webhook(provider, events) {
    return `Webhook (${provider})${events === undefined ? "" : ` ${events.join(" / ")}`}`;
  },
  and: " and ",
  or: " or ",
  triggerChannel: "(the trigger's channel)",
  replyInThread: "Reply in the trigger's thread",
  filterCondition: "pass when",
  iterations(count) {
    return `Results per item (${count})`;
  },
  iterationIndex(index) {
    return `Item ${index}`;
  },
  calls(count) {
    return `Results of the called workflow (${count} steps)`;
  },
  now: "(now)",
  listItem: "(the item itself)",
  runMode(mode) {
    return mode === "test" ? "Test (no Slack posts, only GET http requests)" : "Live";
  },
  stoppedBy(stepId) {
    return `Stopped at ${stepId}`;
  },
  skipCause(cause) {
    switch (cause.kind) {
      case "previous-failed":
        return "An earlier step failed";
      case "stopped":
        return `Stopped at ${cause.by}`;
      case "condition-false":
        return "The if condition is false";
      case "until":
        return `Stopped after ${cause.by}`;
    }
  },
  triggerInput: "Trigger input",
  nextRun(time) {
    return `next ${time}`;
  },
  workflows: "Workflows",
  newWorkflow: "New workflow",
  readOnlyNote:
    "This UI is read-only. Change definitions in the repository (by pull request). Test runs can change only the trigger input.",
  recentRuns: "Recent runs",
  definition: "Definition (YAML)",
  testInput: "Trigger input for test runs (JSON)",
  create: "Create",
  save: "Save",
  testRun: "Test run",
  notFound: "Not found",
  saved: "Saved",
  payloadNotObject: "The trigger input must be a JSON object",
  invalidDefinition: "Invalid definition",
  testResult: "Test result",
  running: "Running…",
  unsaved: "Unsaved changes",
  valid: "Valid definition",
  pickWorkflow: "Pick a workflow on the left, or create a new one",
  requestFailed(status) {
    return `The request to the server failed (${status})`;
  },
  newWorkflowSource: NEW_WORKFLOW_SOURCE,
};
