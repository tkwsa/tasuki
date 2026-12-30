import type { App } from "@slack/bolt";
import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import { logEvent } from "@tasuki/core/log.ts";
import { APPROVAL_ACTION } from "@tasuki/core/workflow/approval-message.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import type { OnClick } from "./approval-click.ts";
import { memoryBotLimit } from "./bot-throttle.ts";
import { createDispatch } from "./dispatch.ts";
import type { SlackDelivery, SlackPost } from "./payload.ts";

function deliveryOf(eventId: string, retryNum: number | undefined): SlackDelivery {
  return { eventId, retry: (retryNum ?? 0) > 0 };
}

/**
 * Bolt で受けたイベントを dispatch に渡す。
 * Slack は 3 秒以内の応答を求めるので、積むだけにして、積み終えてから ack する。
 */
export function registerHandlers(
  app: App,
  store: WorkflowStore,
  queue: JobQueue,
  onClick?: OnClick,
): void {
  const dispatch = createDispatch(store, queue, memoryBotLimit());

  app.command(/.*/, async function ({ command, ack }) {
    const text = await dispatch.command(command);
    await ack(text === undefined ? undefined : { response_type: "ephemeral", text });
  });

  if (onClick !== undefined) {
    app.action(APPROVAL_ACTION, async function ({ body, ack }) {
      await onClick(body);
      await ack();
    });
  }

  app.message(async function ({ message, context, body }) {
    await dispatch.message(
      message as SlackPost,
      context,
      deliveryOf(body.event_id, context.retryNum),
    );
  });

  app.event("app_mention", async function ({ event, context, body }) {
    await dispatch.mention(
      event as SlackPost,
      context,
      deliveryOf(body.event_id, context.retryNum),
    );
  });

  app.error(async function (error) {
    logEvent("error", "slack.failed", { error: error.message });
    // 投げ直すと、HTTP では失敗を返して Slack に送り直してもらえる（Socket Mode は先に ack しているので送り直されない）
    throw error;
  });
}
