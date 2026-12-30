# Running on your own server

English | [日本語](self-hosting.ja.md)

Once you have finished "[Using it in your own repository](../README.md#using-it-in-your-own-repository)" and "[Connecting to Slack](../README.md#connecting-to-slack)", a server that stays up only needs to keep `tasuki start` running.

- Run a single instance. With two, each one only checks its own records, so scheduled workflows run twice (they run once if the instances [share state through Firestore](#sharing-state-through-firestore))
- Events that started running are remembered for 7 days in the same file as the run history (`RUNS_DB`), and don't run again if they arrive twice. With `RUNS_DB=memory` they are forgotten on restart
- If the process stops partway through a run, the run is neither resumed nor restarted as long as `RUNS_DB` is kept, because its side effects would repeat. About 4 minutes after you start it again, the history shows the run as "Interrupted". Check how far it got, and trigger it again if needed
- The UI has no authentication, so don't expose it

Where a process can't stay up, receive over HTTP, and split the parts if you need to.

## Receiving over HTTP (Events API)

Socket Mode keeps a connection open to Slack, so the process has to keep running. In environments that start only when a request arrives (such as Cloud Run with a minimum of 0 instances), receive over HTTP instead.

1. Set `SLACK_MODE=http` and `SLACK_SIGNING_SECRET` (the Signing Secret under "Basic Information") in `.env`. `SLACK_APP_TOKEN` isn't needed
2. Requests from Slack are received at `/slack/events` on `SLACK_PORT` (default 3001) and `SLACK_HOST` (default 0.0.0.0). Point your public URL there
3. In the manifest, set `settings.socket_mode_enabled` to `false`, set `settings.event_subscriptions.request_url`, `settings.interactivity.request_url` (for `approval` buttons) and each slash command's `url` to `https://<public URL>/slack/events`, and update the app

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
- Duplicates are stopped in two places. The Gateway names each task after its event, so Cloud Tasks rejects a second one. Cloud Tasks can also deliver the same task twice, so the Worker checks `RUNS_DB` before running. For the Worker's check to hold across instances and restarts, [share state through Firestore](#sharing-state-through-firestore). Without that, these cases aren't caught, and the run happens again:
  - There are two or more Worker instances and the copy reaches another one (when each has its own `RUNS_DB`)
  - The Worker restarted and lost its records (`RUNS_DB=memory`, or files on Cloud Run). This includes a Worker that crashes mid-run and gets the task again from Cloud Tasks
  - The same event arrives after Cloud Tasks has released the task name (up to 24 hours after the task is gone, or 9 days for queues created with `queue.yaml`)
- Failures of slash commands are sent back by the Worker through the command's `response_url`
- The Worker listens on `PORT` (default 3200) and `HOST` (default 127.0.0.1). On Cloud Run set `HOST=0.0.0.0`
- Cloud Run routes one port per service. Slack over HTTP and webhooks listen on different ports, so on Cloud Run run the webhook receiver as a separate Gateway service (no Slack variables, `WEBHOOK_PORT` set to the container port, `WEBHOOK_HOST=0.0.0.0`)
- Queued runs don't wait for each other. A schedule that fires every minute for a workflow that takes five minutes runs five at once
- To run schedules with Cloud Scheduler, set `EXTERNAL_SCHEDULER=true` on the Gateway and have Cloud Scheduler send `POST /jobs` to the Worker with the `x-tasuki-token` header and a body such as `{"workflowId":"daily-report","source":"schedule","trigger":{"channel":"C0123456789"}}`
- If Cloud Scheduler sends the same scheduled run twice, it runs once: tasuki compares the headers it adds (`X-CloudScheduler-JobName` and `X-CloudScheduler-ScheduleTime`). When something else calls `POST /jobs`, put an `id` (letters, digits, `-` and `_`, up to 100 characters) in the body to get the same check. Without an `id`, every request runs

|                           | Local                                | Production (example)                                                                                                 |
| ------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Slack                     | Socket Mode                          | HTTP (`SLACK_MODE=http`)                                                                                             |
| Queue                     | In the same process (`QUEUE=memory`) | Cloud Tasks                                                                                                          |
| Schedules                 | croner inside the process            | Cloud Scheduler → Worker (`EXTERNAL_SCHEDULER=true`)                                                                 |
| Secrets                   | `.env`                               | Secret Manager, passed as environment variables                                                                      |
| Definitions               | `workflows/`                         | `workflows/` baked into the image (every service reads the same definitions)                                         |
| Run history and job state | SQLite file (`RUNS_DB`)              | [Firestore](#sharing-state-through-firestore) (`RUNS_DB=firestore://...`). Runs from every Worker appear in one list |

## Sharing state through Firestore

With several Workers, or on Cloud Run, point `RUNS_DB` at Firestore. Every Worker then sees the same job state and the same run history.

```bash
RUNS_DB="firestore://projects/<project>/databases/(default)"
```

1. Create a Firestore database in Native mode

   ```bash
   gcloud firestore databases create --location=<location>
   ```
2. Give the service account of the Worker (and of the UI) `roles/datastore.user`. Tokens come from the metadata server, so run it on GCP
3. Create the index the UI needs to list runs per workflow. Without it, only that list fails to load

   ```bash
   gcloud firestore indexes composite create --collection-group=tasuki_runs \
     --field-config=field-path=workflowId,order=ascending \
     --field-config=field-path=savedAt,order=descending
   ```
4. Turn on deletion of old records. Without it, they pile up

   ```bash
   gcloud firestore fields ttls update expireAt --collection-group=tasuki_jobs --enable-ttl
   gcloud firestore fields ttls update expireAt --collection-group=tasuki_runs --enable-ttl
   ```

Existing SQLite history isn't moved. Set `RUNS_DB` back to return to the earlier history. Neither side knows about jobs that ran on the other, so an event delivered again around the switch runs again.

**Viewing runs**: run the one-process version with the same `RUNS_DB`, no Slack tokens, `EXTERNAL_SCHEDULER=true` and `UI_READ_ONLY=true`. It receives nothing and shows the history of every Worker. It gets its token from the metadata server, so run it on GCP (a Compute Engine VM, for example). It has no authentication, so don't expose it; reach it through SSH port forwarding.

**What is and isn't guaranteed**

- Only one Worker can take a job, and a finished job doesn't run again after a restart. Jobs are remembered for 40 days and history is kept for 90 (with step 4; the actual deletion usually follows within 24 hours). The same job arriving after 40 days runs again
- While a job runs, the Worker extends its 4-minute lease every minute. A job whose lease runs out is recorded as interrupted in the history and the logs (`run.interrupted`). Any running Worker or UI process looks for these once a minute. With zero instances, or while a Cloud Run instance waits under the default setting (CPU only during requests), they show up at the next request or start
- How far an interrupted job got (whether its Slack post went out, for example) is unknown, so it isn't run again automatically. Check, then trigger the event again
- Side effects on other services can't be guaranteed to happen exactly once
- When Firestore can't be reached, the job doesn't run and the Worker answers 500, leaving the retry to Cloud Tasks. Allow at least 2 attempts on the queue. With `QUEUE=memory` nothing resends it, so that event is lost (a `job.claim_failed` log remains)
- If a write reaches Firestore but the answer is lost and the retries fail too, a job can be recorded as interrupted without having run a single step. It won't run when resent, so trigger it again

**Rough cost**: each run takes 3 writes (start, end, history) and 1 read. Runs longer than a minute add 1 read and 1 write per minute. On top of that come 1 read per minute for each running process, up to 50 reads each time a run list opens, and deletions of expired records. The free tier covers 50,000 reads and 20,000 writes a day (TTL deletions aren't included). See [Firestore pricing](https://firebase.google.com/docs/firestore/pricing) for current prices.

This hasn't been tried against the real Firestore yet (it's tested with a server that imitates its REST API). Setting `FIRESTORE_EMULATOR_HOST` sends requests to the emulator instead.
