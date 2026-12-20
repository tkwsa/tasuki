// Gateway だけを動かす入口。Slack・定期実行・Webhook を受けて Cloud Tasks に積み、ワークフローは Worker が動かす
import { mkdir } from "node:fs/promises";
import { SHUTDOWN_GRACE_MS, WORKFLOWS_DIR } from "@tasuki/core/env.ts";
import { queueConfigFromEnv } from "@tasuki/core/jobs/queue-config.ts";
import { createQueue } from "@tasuki/core/jobs/queue-from-env.ts";
import { WorkflowStore } from "@tasuki/core/workflow/store.ts";
import { directoryFiles } from "@tasuki/core/workflow/store-fs.ts";
import { createGateway } from "./gateway.ts";

await mkdir(WORKFLOWS_DIR, { recursive: true });
const store = new WorkflowStore(directoryFiles(WORKFLOWS_DIR));
const gateway = createGateway(store, createQueue(queueConfigFromEnv(process.env), null), []);
await gateway.start(function slackDown() {
  // Socket Mode で Slack につながらなくても、Webhook と定期実行は受け続ける
});

async function shutdown(): Promise<void> {
  const timer = setTimeout(function giveUp() {
    process.exit(1);
  }, SHUTDOWN_GRACE_MS);
  await gateway.stop();
  clearTimeout(timer);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
