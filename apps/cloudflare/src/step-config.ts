// 失敗してもやり直さない。Workflows ごと落ちたときは、これだけでは防げないので印（step-starts.ts）と合わせて使う
export const RUN_ONCE = { retries: { limit: 0, delay: 0 }, timeout: "6 hours" };
/** 何度やり直しても同じになる、読み込みと記録 */
export const RECORD = { retries: { limit: 3, delay: 1000 }, timeout: "1 minute" };

export const STARTED_BEFORE = "前に動かし始めている。投稿などが重ならないよう、動かし直さない";
