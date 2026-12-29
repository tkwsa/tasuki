# Running on your own server

English | [日本語](self-hosting.ja.md)

Once you have finished "[Using it in your own repository](../README.md#using-it-in-your-own-repository)" and "[Connecting to Slack](../README.md#connecting-to-slack)", a server that stays up only needs to keep `tasuki start` running.

- Run a single instance. With two, each one only checks its own records, so scheduled workflows run twice
- Events that started running are remembered for 7 days in the same file as the run history (`RUNS_DB`), and don't run again if they arrive twice. With `RUNS_DB=memory` they are forgotten on restart
- If the process stops partway through a run, the run is neither resumed nor restarted as long as `RUNS_DB` is kept, because its side effects would repeat
- The UI has no authentication, so don't expose it

Where a process can't stay up, receive over HTTP, and split the parts if you need to.

## Receiving over HTTP (Events API)

Socket Mode keeps a connection open to Slack, so the process has to keep running. In environments that start only when a request arrives (such as Cloud Run with a minimum of 0 instances), receive over HTTP instead.

1. Set `SLACK_MODE=http` and `SLACK_SIGNING_SECRET` (the Signing Secret under "Basic Information") in `.env`. `SLACK_APP_TOKEN` isn't needed
2. Requests from Slack are received at `/slack/events` on `SLACK_PORT` (default 3001) and `SLACK_HOST` (default 0.0.0.0). Point your public URL there
3. In the manifest, set `settings.socket_mode_enabled` to `false`, set `settings.event_subscriptions.request_url` and each slash command's `url` to `https://<public URL>/slack/events`, and update the app

- Bolt verifies request signatures. Commands and events are acknowledged before the workflow runs, so they stay within Slack's 3-second limit while an instance is running. Starting from 0 instances can take more than 3 seconds, and Slack then shows a timeout for slash commands (the workflow still runs afterwards)
- Keep `SLACK_PORT` different from the UI's `PORT` (tasuki refuses to start if they are the same). Over HTTP, tasuki also refuses to start if it can't open the listener. On platforms that set `PORT` for you, such as Cloud Run, set the container port to `SLACK_PORT` and give the UI's `PORT` a different value
- With the default `QUEUE=memory`, workflows keep running after the response. On platforms that throttle CPU once a response is sent, allocate CPU outside request handling too (on Cloud Run, "CPU always allocated"). Otherwise long workflows stop partway. With `QUEUE=cloud-tasks` the Worker runs them inside a request, so this isn't needed
- On a stop signal (SIGTERM), tasuki waits up to 8 seconds for running workflows before exiting. Longer ones are cut off
- The UI (`PORT` / `HOST`) stays on its own port and has no authentication, so don't expose it
- Scheduled runs (the `schedule` trigger) use a clock inside the process, so they don't run while there are 0 instances. If you use them, set the minimum instances to 1 or run in Socket Mode

## Running the parts separately

This setup runs from the source in the tasuki repository (the CLI package has no entry point for running the Gateway or the Worker on its own).

`pnpm dev` / `pnpm start` run everything in one process. In production, the parts can run as separate services:

| Part    | Entry point                          | Does                                                                                                                                                                      |
| ------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway | `apps/gateway/src/main.ts`           | Receives Slack events, schedules and webhooks, turns each into a job (which workflow, with which input) and puts it on the queue. Doesn't run workflows                   |
| Worker  | `apps/worker/src/main.ts`            | Receives jobs at `POST /jobs` and runs them with the definition saved at that moment (if its version differs from when the job was queued, the job fails without running) |
| Studio  | (in the one-process version for now) | The UI and test runs (a view-only UI can run as a separate Worker on Cloudflare)                                                                                          |

Every receiver acknowledges only after the job is queued. Set `QUEUE=cloud-tasks` to use Cloud Tasks; the default `memory` runs jobs in the same process.

| Variable                      | Used by              | Meaning                                                                                                                                                                                                               |
| ----------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `QUEUE`                       | Gateway, one-process | `memory` (default) or `cloud-tasks`. The Gateway on its own requires `cloud-tasks`                                                                                                                                    |
| `CLOUD_TASKS_QUEUE`           | Gateway              | `projects/<project>/locations/<location>/queues/<queue>`                                                                                                                                                              |
| `WORKER_URL`                  | Gateway              | The Worker's `https://.../jobs`                                                                                                                                                                                       |
| `WORKER_TOKEN`                | Gateway, Worker      | A shared secret of 32 characters or more, sent as `x-tasuki-token`. The Worker refuses to start without it                                                                                                            |
| `CLOUD_TASKS_SERVICE_ACCOUNT` | Gateway              | If set, tasks carry an OIDC token for this service account (to pass Cloud Run authentication on the Worker)                                                                                                           |
| `EXTERNAL_SCHEDULER`          | Gateway, one-process | `true` stops the in-process cron (when Cloud Scheduler starts the schedules instead)                                                                                                                                  |
| `RUN_OTHER_VERSION`           | Worker, one-process  | `true` runs the current definition even if it changed after the job was queued. When the Gateway and the Worker are deployed separately, their versions differ until both are updated, and by default those jobs fail |

- The Gateway gets the Cloud Tasks access token from the metadata server, so it runs on GCP (Cloud Run and so on)
- The Worker answers 200 even when the workflow fails, because a failure is a result, and resending would repeat its side effects. Set the queue's max attempts with that in mind. Cloud Tasks waits up to its dispatch deadline (10 minutes by default) for the Worker to answer, so a long `wait` needs a longer deadline
- Duplicates are stopped in two places. The Gateway names each task after its event, so Cloud Tasks rejects a second one. Cloud Tasks can also deliver the same task twice, so the Worker checks `RUNS_DB` before running. These cases aren't caught, and the run happens again:
  - There are two or more Worker instances and the copy reaches another one (each has its own `RUNS_DB`)
  - The Worker restarted and lost its records (`RUNS_DB=memory`, or files on Cloud Run). This includes a Worker that crashes mid-run and gets the task again from Cloud Tasks
  - The same event arrives after Cloud Tasks has released the task name (up to 24 hours after the task is gone, or 9 days for queues created with `queue.yaml`)
- Failures of slash commands are sent back by the Worker through the command's `response_url`
- The Worker listens on `PORT` (default 3200) and `HOST` (default 127.0.0.1). On Cloud Run set `HOST=0.0.0.0`
- Cloud Run routes one port per service. Slack over HTTP and webhooks listen on different ports, so on Cloud Run run the webhook receiver as a separate Gateway service (no Slack variables, `WEBHOOK_PORT` set to the container port, `WEBHOOK_HOST=0.0.0.0`)
- Queued runs don't wait for each other. A schedule that fires every minute for a workflow that takes five minutes runs five at once
- To run schedules with Cloud Scheduler, set `EXTERNAL_SCHEDULER=true` on the Gateway and have Cloud Scheduler send `POST /jobs` to the Worker with the `x-tasuki-token` header and a body such as `{"workflowId":"daily-report","source":"schedule","trigger":{"channel":"C0123456789"}}`
- If Cloud Scheduler sends the same scheduled run twice, it runs once: tasuki compares the headers it adds (`X-CloudScheduler-JobName` and `X-CloudScheduler-ScheduleTime`). When something else calls `POST /jobs`, put an `id` (letters, digits, `-` and `_`, up to 100 characters) in the body to get the same check. Without an `id`, every request runs

|             | Local                                | Production (example)                                                                                                                                          |
| ----------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slack       | Socket Mode                          | HTTP (`SLACK_MODE=http`)                                                                                                                                      |
| Queue       | In the same process (`QUEUE=memory`) | Cloud Tasks                                                                                                                                                   |
| Schedules   | croner inside the process            | Cloud Scheduler → Worker (`EXTERNAL_SCHEDULER=true`)                                                                                                          |
| Secrets     | `.env`                               | Secret Manager, passed as environment variables                                                                                                               |
| Definitions | `workflows/`                         | `workflows/` baked into the image (every service reads the same definitions)                                                                                  |
| Run history | SQLite file (`RUNS_DB`)              | Each Worker writes to its own SQLite file, so the UI doesn't show runs from a separately deployed Worker. A shared store (Cloud SQL and so on) is future work |
