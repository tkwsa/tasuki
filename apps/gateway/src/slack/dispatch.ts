import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { type AllowBotRun, throttleBotRuns } from "./bot-throttle.ts";
import { enqueueAll } from "./enqueue.ts";
import {
  isOwnPost,
  matchCommand,
  matchMention,
  matchMessage,
  messageText,
  stripMention,
} from "./match.ts";
import type { SlackCommand, SlackPost, SlackSelf } from "./payload.ts";

export type SlackDispatch = {
  /** 本人に返す文（何も返さないなら undefined） */
  command: (command: SlackCommand) => Promise<string | undefined>;
  /** eventId は Events API の event_id。積めないものがあれば投げる（Slack に失敗を返して送り直してもらう） */
  message: (post: SlackPost, self: SlackSelf, eventId: string | undefined) => Promise<void>;
  mention: (post: SlackPost, self: SlackSelf, eventId: string | undefined) => Promise<void>;
};

/**
 * Slack から届いたものを、当たったワークフローごとの Job にしてキューに積む（動かすのはキューの向こう側）。
 * 受け方（Bolt・Cloudflare Workers）によらず同じ判定にする。
 * 定義は届くたびにストアから読むので、画面で編集した内容は再起動なしで効く
 */
export function createDispatch(
  store: Pick<WorkflowStore, "workflows">,
  queue: JobQueue,
  allowBotRun: AllowBotRun,
): SlackDispatch {
  async function enqueuePost(
    eventId: string | undefined,
    post: SlackPost,
    text: string,
    matched: Workflow[],
  ): Promise<void> {
    const fromBot = post.bot_id !== undefined;
    const workflows = fromBot ? await throttleBotRuns(allowBotRun, matched, post.channel) : matched;
    const failed = await enqueueAll(queue, eventId, workflows, {
      user: post.user ?? "",
      channel: post.channel,
      text,
      ts: post.ts,
      ...(post.bot_id === undefined ? {} : { bot: post.bot_id }),
    });
    if (failed > 0) {
      throw new Error(`${failed} 件のワークフローを積めなかった`);
    }
  }

  return {
    async command({ command, text, response_url: replyUrl, trigger_id: eventId, ...from }) {
      const workflows = matchCommand(await store.workflows(), command);
      if (workflows.length === 0) {
        return `${command} に対応するワークフローが無い`;
      }
      const trigger = { user: from.user_id, channel: from.channel_id, command, text };
      // 失敗は動かした側が response_url に返す
      const failed = await enqueueAll(queue, eventId, workflows, trigger, replyUrl);
      return failed === 0 ? undefined : `${failed} 件のワークフローを動かせなかった`;
    },
    async message(post, self, eventId) {
      // 編集・削除などの subtype 付きは無視する。bot_message（Webhook などからの投稿）は受ける
      const ignored = post.subtype !== undefined && post.subtype !== "bot_message";
      if (ignored || isOwnPost({ botId: post.bot_id, user: post.user }, self)) {
        return;
      }
      const fromBot = post.bot_id !== undefined;
      // 添付の文をつなげるのは bot の投稿だけ（人の投稿の判定と trigger.text は本文だけ）
      const text = fromBot ? messageText(post) : (post.text ?? "");
      await enqueuePost(eventId, post, text, matchMessage(await store.workflows(), text, fromBot));
    },
    async mention(post, self, eventId) {
      if (isOwnPost({ botId: post.bot_id, user: post.user }, self)) {
        return;
      }
      const text = stripMention(post.text ?? "");
      const matched = matchMention(await store.workflows(), text, post.bot_id !== undefined);
      await enqueuePost(eventId, post, text, matched);
    },
  };
}
