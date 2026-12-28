import type { App } from "@slack/bolt";
import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { memoryBotLimit } from "./bot-throttle.ts";
import { createDispatch, type SlackPost } from "./dispatch.ts";
import { isDuplicateDelivery } from "./match.ts";

/**
 * Bolt で受けたイベントを dispatch に渡す。
 * Slack は 3 秒以内の応答を求めるので、積むだけにして、積み終えてから ack する。
 */
export function registerHandlers(app: App, store: WorkflowStore, queue: JobQueue): void {
  const dispatch = createDispatch(store, queue, memoryBotLimit());

  app.use(async function ({ context, next }) {
    if (isDuplicateDelivery(context.retryNum, context.retryReason)) {
      return;
    }
    await next();
  });

  app.command(/.*/, async function ({ command, ack }) {
    const text = await dispatch.command(command);
    await ack(text === undefined ? undefined : { response_type: "ephemeral", text });
  });

  app.message(async function ({ message, context }) {
    await dispatch.message(message as SlackPost, context);
  });

  app.event("app_mention", async function ({ event, context }) {
    await dispatch.mention(event as SlackPost, context);
  });

  app.error(async function (error) {
    console.error("[slack]", error);
  });
}
