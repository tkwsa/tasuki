// Gateway だけを動かす入口。Slack・定期実行・Webhook を受けて Cloud Tasks に積み、ワークフローは Worker が動かす
import { onShutdown } from "@tasuki/core/env.ts";
import { configureLogsFromEnv } from "@tasuki/core/log-env.ts";
import { openWorkflowStore } from "@tasuki/core/workflow/store-fs.ts";
import { createGateway } from "./gateway.ts";
import { queueFromEnv } from "./queue/queue.ts";

configureLogsFromEnv(process.env, "text");
const store = await openWorkflowStore();
const gateway = createGateway(store, queueFromEnv(process.env, null), {});
await gateway.start();
onShutdown(gateway.stop);
