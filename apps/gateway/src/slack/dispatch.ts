import type { JobQueue } from "@tasuki/core/jobs/job.ts";
import type { Workflow } from "@tasuki/core/workflow/schema.ts";
import type { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { type AllowBotRun, throttleBotRuns } from "./bot-throttle.ts";
import { enqueueAll } from "./enqueue.ts";
import {
  type AttachmentText,
  isOwnPost,
  matchCommand,
  matchMention,
  matchMessage,
  messageText,
  stripMention,
} from "./match.ts";

export type SlackCommand = {
  command: string;
  text: string;
  user_id: string;
  channel_id: string;
  response_url: string;
};

export type SlackPost = {
  subtype?: string | undefined;
  bot_id?: string | undefined;
  user?: string | undefined;
  channel: string;
  text?: string | undefined;
  ts: string;
  attachments?: AttachmentText[] | undefined;
};

/** tasuki 自身の id。自分の投稿で起動しないために使う */
export type SlackSelf = { botId?: string | undefined; botUserId?: string | undefined };

export type SlackDispatch = {
  /** 本人に返す文（何も返さないなら undefined） */
  command: (command: SlackCommand) => Promise<string | undefined>;
  message: (post: SlackPost, self: SlackSelf) => Promise<void>;
  mention: (post: SlackPost, self: SlackSelf) => Promise<void>;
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
  async function enqueuePost(post: SlackPost, text: string, matched: Workflow[]): Promise<void> {
    const fromBot = post.bot_id !== undefined;
    const workflows = fromBot ? await throttleBotRuns(allowBotRun, matched, post.channel) : matched;
    await enqueueAll(queue, workflows, {
      user: post.user ?? "",
      channel: post.channel,
      text,
      ts: post.ts,
      ...(post.bot_id === undefined ? {} : { bot: post.bot_id }),
    });
  }

  return {
    async command({ command, text, user_id: user, channel_id: channel, response_url: replyUrl }) {
      const workflows = matchCommand(await store.workflows(), command);
      if (workflows.length === 0) {
        return `${command} に対応するワークフローが無い`;
      }
      // 失敗は動かした側が response_url に返す
      const failed = await enqueueAll(queue, workflows, { user, channel, command, text }, replyUrl);
      return failed === 0 ? undefined : `${failed} 件のワークフローを動かせなかった`;
    },
    async message(post, self) {
      // 編集・削除などの subtype 付きは無視する。bot_message（Webhook などからの投稿）は受ける
      const ignored = post.subtype !== undefined && post.subtype !== "bot_message";
      if (ignored || isOwnPost({ botId: post.bot_id, user: post.user }, self)) {
        return;
      }
      const fromBot = post.bot_id !== undefined;
      // 添付の文をつなげるのは bot の投稿だけ（人の投稿の判定と trigger.text は本文だけ）
      const text = fromBot ? messageText(post) : (post.text ?? "");
      await enqueuePost(post, text, matchMessage(await store.workflows(), text, fromBot));
    },
    async mention(post, self) {
      if (isOwnPost({ botId: post.bot_id, user: post.user }, self)) {
        return;
      }
      const text = stripMention(post.text ?? "");
      const matched = matchMention(await store.workflows(), text, post.bot_id !== undefined);
      await enqueuePost(post, text, matched);
    },
  };
}
