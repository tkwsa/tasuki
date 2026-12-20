import type { App } from "@slack/bolt";
import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { JsonObject, Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { createBotThrottle } from "./bot-throttle.ts";
import {
  isDuplicateDelivery,
  isOwnPost,
  matchCommand,
  matchMention,
  matchMessage,
  messageText,
  stripMention,
} from "./match.ts";

/**
 * Slack のイベントを、当たったワークフローごとの Job にしてキューに積む（動かすのはキューの向こう側）。
 * 定義はイベントのたびにストアから読むので、画面で編集した内容は再起動なしで効く。
 * Slack は 3 秒以内の応答を求めるので、積むだけにして、積み終えてから ack する。
 */
export function registerHandlers(app: App, store: WorkflowStore, queue: JobQueue): void {
  app.use(async function ({ context, next }) {
    if (isDuplicateDelivery(context.retryNum, context.retryReason)) {
      return;
    }
    await next();
  });

  const throttle = createBotThrottle();

  async function enqueueAll(workflows: Workflow[], trigger: JsonObject, replyUrl?: string) {
    const reply = replyUrl === undefined ? {} : { replyUrl };
    await Promise.all(
      workflows.map(function (workflow) {
        return queue.enqueue({ workflowId: workflow.id, trigger, source: "slack", ...reply });
      }),
    );
  }

  app.command(/.*/, async function ({ command, ack }) {
    const workflows = matchCommand(await store.workflows(), command.command);
    if (workflows.length === 0) {
      await ack({
        response_type: "ephemeral",
        text: `${command.command} に対応するワークフローが無い`,
      });
      return;
    }
    // 失敗は動かした側が response_url に返す
    await enqueueAll(
      workflows,
      {
        user: command.user_id,
        channel: command.channel_id,
        command: command.command,
        text: command.text,
      },
      command.response_url,
    );
    await ack();
  });

  app.message(async function ({ message, context }) {
    // 編集・削除などの subtype 付きは無視する。bot_message（Webhook などからの投稿）は受ける
    if (message.subtype !== undefined && message.subtype !== "bot_message") {
      return;
    }
    const user = "user" in message ? message.user : undefined;
    if (isOwnPost({ botId: message.bot_id, user }, context)) {
      return;
    }
    const fromBot = message.bot_id !== undefined;
    // 添付の文をつなげるのは bot の投稿だけ（人の投稿の判定と trigger.text は今までどおり本文だけ）
    const text = fromBot ? messageText(message) : (message.text ?? "");
    const matched = matchMessage(await store.workflows(), text, fromBot);
    await enqueueAll(fromBot ? throttle(matched, message.channel) : matched, {
      user: user ?? "",
      channel: message.channel,
      text,
      ts: message.ts,
      ...(fromBot ? { bot: message.bot_id ?? "" } : {}),
    });
  });

  app.event("app_mention", async function ({ event, context }) {
    if (isOwnPost({ botId: event.bot_id, user: event.user }, context)) {
      return;
    }
    const fromBot = event.bot_id !== undefined;
    const text = stripMention(event.text);
    const matched = matchMention(await store.workflows(), text, fromBot);
    await enqueueAll(fromBot ? throttle(matched, event.channel) : matched, {
      user: event.user ?? "",
      channel: event.channel,
      text,
      ts: event.ts,
      ...(fromBot ? { bot: event.bot_id ?? "" } : {}),
    });
  });

  app.error(async function (error) {
    console.error("[slack]", error);
  });
}
