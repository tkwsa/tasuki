import type { SkipCause } from "@tasuki/core/workflow/engine.ts";
import type { Locale } from "../server/routes-deps.ts";
import type { CheckMessages } from "./messages-check.ts";
import type { DebugMessages } from "./messages-debug.ts";
import type { EditMessages } from "./messages-edit.ts";
import { en } from "./messages-en.ts";
import type { GraphMessages } from "./messages-graph.ts";
import { ja } from "./messages-ja.ts";
import type { TestModeMessages } from "./messages-test-mode.ts";
import type { VersionMessages } from "./messages-version.ts";

export type { Locale };

/** 画面の文言。エンジンが返すエラー文は含まない（日本語のまま出る） */
export type Messages = EditMessages &
  CheckMessages &
  DebugMessages &
  GraphMessages &
  TestModeMessages &
  VersionMessages & {
    lang: Locale;
    dateLocale: string;
    slackStatus: (connected: boolean) => string;
    command: (command: string) => string;
    message: (pattern: string) => string;
    mention: (pattern: string | undefined) => string;
    schedule: (cron: string, timezone: string | undefined) => string;
    webhook: (provider: string, events: string[] | undefined) => string;
    and: string;
    or: string;
    triggerChannel: string;
    replyInThread: string;
    filterCondition: string;
    now: string;
    listItem: string;
    iterations: (count: number) => string;
    iterationIndex: (index: number) => string;
    calls: (count: number) => string;
    runMode: (mode: "live" | "test") => string;
    stoppedBy: (stepId: string) => string;
    skipCause: (cause: SkipCause) => string;
    triggerInput: string;
    nextRun: (time: string) => string;
    workflows: string;
    newWorkflow: string;
    readOnlyNote: string;
    invalidDefinition: string;
    recentRuns: string;
    definition: string;
    testInput: string;
    testResult: string;
    create: string;
    save: string;
    testRun: string;
    running: string;
    saved: string;
    unsaved: string;
    valid: string;
    notFound: string;
    pickWorkflow: string;
    payloadNotObject: string;
    requestFailed: (status: number) => string;
    /** 新規作成で最初から入れておく定義 */
    newWorkflowSource: string;
  };

export const MESSAGES: Record<Locale, Messages> = { ja, en };
