// ワークフローを動かすときに使う環境変数
import { positiveIntEnv } from "./env.ts";
import { type HttpPolicy, parseAllowedHosts } from "./workflow/engine/http-policy.ts";

/** http ステップの制限（HTTP_ALLOWED_HOSTS・HTTP_MAX_RESPONSE_BYTES）。宛先を設定しなければ絞らない */
export function httpPolicyEnv(): HttpPolicy {
  const hosts = process.env.HTTP_ALLOWED_HOSTS ?? "";
  const maxResponseBytes = positiveIntEnv("HTTP_MAX_RESPONSE_BYTES");
  return {
    ...(hosts === "" ? {} : { allowedHosts: parseAllowedHosts(hosts) }),
    ...(maxResponseBytes === undefined ? {} : { maxResponseBytes }),
  };
}

// ワークフローから引ける環境変数。Slack のトークンなどを引けないよう、接頭辞で絞る
const WORKFLOW_ENV_PREFIX = "WF_";
// Webhook の署名を確かめるためだけの鍵。テンプレートからは引けない
const WEBHOOK_SECRET_PREFIX = "WEBHOOK_SECRET_";

function envWithPrefix(env: NodeJS.ProcessEnv, prefix: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(function ([key, value]) {
      return key.startsWith(prefix) && value !== undefined ? [[key, value]] : [];
    }),
  );
}

/** ワークフローのテンプレートから `{{ env.NAME }}` で引ける環境変数 */
export function workflowEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return envWithPrefix(env, WORKFLOW_ENV_PREFIX);
}

/** Webhook の署名の鍵を引ける環境変数。以前からの WF_ も使える */
export function webhookEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return { ...workflowEnv(env), ...envWithPrefix(env, WEBHOOK_SECRET_PREFIX) };
}
