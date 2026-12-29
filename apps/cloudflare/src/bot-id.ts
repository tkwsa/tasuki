import { logEvent } from "@tasuki/core/log.ts";

// 起動している間は変わらないので、分かったものを覚えておく
const known = new Map<string, string>();

/** 自分の bot id を auth.test で引く。引けなければ undefined（bot の投稿をすべて自分のものとみなす） */
export async function fetchBotId(token: string, send: typeof fetch): Promise<string | undefined> {
  const cached = known.get(token);
  if (cached !== undefined) {
    return cached;
  }
  try {
    const response = await send("https://slack.com/api/auth.test", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    const body = (await response.json()) as { bot_id?: string; error?: string };
    if (body.bot_id === undefined) {
      throw new Error(body.error ?? `HTTP ${response.status}`);
    }
    known.set(token, body.bot_id);
    return body.bot_id;
  } catch (error) {
    logEvent("error", "slack.bot_id_failed", { error: (error as Error).message });
    return undefined;
  }
}
