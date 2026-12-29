import type { AttachmentText } from "./match.ts";

/** Events API の 1 回の配信。送り直しでも eventId は変わらない */
export type SlackDelivery = { eventId: string | undefined; retry: boolean };

export type SlackCommand = {
  command: string;
  text: string;
  user_id: string;
  channel_id: string;
  response_url: string;
  /** 1 回の入力ごとに変わる */
  trigger_id?: string | undefined;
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
