import { configureLogs, type LogFormat } from "./log.ts";
import { webhookEnv } from "./workflow-env.ts";

// WF_ と WEBHOOK_SECRET_ のほかに tasuki が読む秘密
const SECRET_NAMES = [
  "SLACK_BOT_TOKEN",
  "SLACK_APP_TOKEN",
  "SLACK_SIGNING_SECRET",
  "ANTHROPIC_API_KEY",
  "WORKER_TOKEN",
];

/** LOG_FORMAT（text か json。未設定なら fallback）でログの形を決め、環境変数にある秘密を伏せ字にする */
export function configureLogsFromEnv(env: NodeJS.ProcessEnv, fallback: LogFormat): void {
  const raw = env.LOG_FORMAT ?? "";
  if (raw !== "" && raw !== "text" && raw !== "json") {
    throw new Error(`LOG_FORMAT は text か json にする（${raw}）`);
  }
  const secrets = SECRET_NAMES.flatMap(function (name) {
    const value = env[name];
    return value === undefined ? [] : [[name, value]];
  });
  configureLogs(raw === "" ? fallback : raw, {
    ...webhookEnv(env),
    ...Object.fromEntries(secrets),
  });
}
