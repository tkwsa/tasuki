# Running on Cloudflare Workers

English | [日本語](cloudflare.ja.md)

This guide runs the Slack receiver, scheduled runs and webhooks on Cloudflare and deploys them on every push to GitHub. Follow it from top to bottom.

| Role                         | Uses                                                  |
| ---------------------------- | ----------------------------------------------------- |
| Receiving Slack and webhooks | A Worker (`/slack/events`, `/webhooks/<id>`)          |
| Running workflows            | Workflows (failed runs are not retried automatically) |
| Scheduled runs               | A Cron Trigger that fires every minute                |
| Run history                  | D1 (the table is created on first use)                |
| Definitions                  | `workflows/` is bundled at deploy time                |

You need:

- A repository set up as in "[Using it in your own repository](../README.md#using-it-in-your-own-repository)", with the tarball committed in `vendor/`
- Cloudflare and GitHub accounts, and a Slack workspace where you can install apps

## 1. Add the configuration

1. Create the settings. This adds `wrangler.jsonc` (the receiver), `wrangler.studio.jsonc` (the UI) and `slack-app-manifest.cloudflare.yaml`, and fills in what is missing in `scripts`, `.gitignore` and `pnpm-workspace.yaml`. Existing files are never overwritten

   ```sh
   pnpm exec tasuki init --cloudflare
   ```

2. Run `pnpm add -D wrangler` (do step 1 first, or pnpm stops because of unapproved build scripts)
3. Check it with `pnpm run deploy --dry-run`. It deploys nothing and stops if a definition is invalid
4. Commit everything, including the lockfile, and push to GitHub

## 2. Connect GitHub and deploy

In the Cloudflare dashboard, choose "Workers & Pages" → "Create application" → "GitHub", pick the repository and use these values.

| Field           | Value                                     |
| --------------- | ----------------------------------------- |
| Worker name     | The `name` in `wrangler.jsonc` (`tasuki`) |
| Build command   | Leave empty                               |
| Deploy command  | `pnpm run deploy`                         |
| Preview command | `pnpm run deploy --dry-run`               |

When the deploy finishes, note the Worker's URL (`https://<Worker name>.<subdomain>.workers.dev`). Opening it returns 404, which is expected. The D1 database is created at this point.

## 3. Connect the Slack app

1. In `slack-app-manifest.cloudflare.yaml`, replace `WORKER_URL` with the URL you noted (without `https://`). If any workflow runs from a command, uncomment `slash_commands` and list it there
2. On [Slack API](https://api.slack.com/apps), choose "Create New App" → "From an app manifest", paste it and install the app to your workspace
3. In the Worker's "Settings" → "Variables and Secrets", add these with the type "Secret" and deploy

   | Name                   | Value                                                          |
   | ---------------------- | -------------------------------------------------------------- |
   | `SLACK_SIGNING_SECRET` | The Signing Secret under "Basic Information"                   |
   | `SLACK_BOT_TOKEN`      | The Bot User OAuth Token (`xoxb-`) under "OAuth & Permissions" |
   | `ANTHROPIC_API_KEY`    | Only if you use `llm` steps                                    |
   | `WF_*`                 | Only if your workflows read them                               |
   | `WEBHOOK_SECRET_*`     | Only if a workflow receives webhooks                           |

   Put settings that aren't secret, such as `HTTP_ALLOWED_HOSTS`, under `vars` in `wrangler.jsonc`. If you add them in the dashboard with the type "Text", the next deploy removes them and the limit on destinations is gone

4. Under "Event Subscriptions" in the Slack app, check that the Request URL is Verified. If it isn't, press "Retry"
5. Invite the app to the channels you use and try a workflow

If you also run `pnpm dev` locally in the same channels, use separate apps for local and production. An app switched to HTTP can't be received over Socket Mode.

## 4. Add the UI (optional)

You can deploy a view-only UI for definitions and run history as a separate Worker. It can't edit or test-run anything. Only people who sign in through [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) can open it, and the Worker also verifies the Access JWT, so nothing is exposed if Access is turned off by mistake.

1. Set `database_id` in `wrangler.studio.jsonc` to the ID of the receiver's D1 database (under "D1" → `tasuki` in the Cloudflare dashboard) and push
2. Connect the same repository again as in "2. Connect GitHub and deploy", with the Worker name `tasuki-studio`, the deploy command `pnpm run deploy:studio` and the preview command `pnpm run deploy:studio --dry-run`. Opening it returns 503 at this point
3. In this Worker's "Access" tab, choose "Protect this Worker behind Access" → "All traffic", allow only the people who may see it, and press "Apply Access"
4. Set these two in `wrangler.studio.jsonc` and push. Neither is a secret

   | Name                 | Value                                                                                                                                           |
   | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
   | `ACCESS_TEAM_DOMAIN` | `https://<your team>.cloudflareaccess.com`                                                                                                      |
   | `ACCESS_AUD`         | The Application Audience (AUD) Tag, in Zero Trust under "Access controls" → "Applications" → "Edit" on this application → "Additional settings" |

5. Open the Worker's URL and check that the UI appears after you sign in, and that a private window stops at the sign-in page

## Day to day

- Both Workers bundle the definitions. Changing `workflows/` and pushing to main redeploys both
- To update tasuki or go back, see "[Updating tasuki and going back](../README.md#updating-tasuki-and-going-back)"
- To try the Workers environment locally, put the secrets in `.dev.vars` and run `pnpm dev:cf`

## Noticing failures

**A completed Workflows instance doesn't mean the workflow succeeded.** When a step fails, tasuki records the failure and ends normally, so Cloudflare's Workflows page shows the instance as Complete. It shows Errored when the run was cut off (by a timeout, for example) or couldn't start (because of a wrong setting, for example).

- In the Worker's "Logs", look for lines where `event` is `run.finished` and `status` is `failed`. The fields are described in "[Logs](../README.md#logs)" in the README
- The Workflows instance ID is the same as `jobId` / `runId` in the logs and the ID in the UI's URL (`/#/runs/<id>`). The return value of the instance's `run` step (`record` with saved steps) also shows `succeeded`, `failed`, `missing-definition` when there is no definition, or `version-mismatch` when a deploy changed the definition after the event was received
- To always run the current definition instead of failing with `version-mismatch`, add `"vars": { "RUN_OTHER_VERSION": "true" }` to `wrangler.jsonc` (a "Text" variable added in the dashboard is removed by the next deploy)
- For workflows that should report failures to Slack, write `onError`. It doesn't run when the run is cut off, so check the `run.interrupted` logs or the history for those

## Resuming partway (experimental)

Add `"DURABLE_STEPS": "true"` to `vars` in `wrangler.jsonc` to save the result of each step as it runs. If the Worker goes down, finished HTTP and LLM calls aren't repeated, and a `wait` continues for the remaining time only.

- It applies only to workflows without `loop`, `workflow` or `onError`. Others run as before
- Workflows with `approval` always run this way, regardless of this setting
- If a write was sent but its result is unknown, or the Worker went down during an outgoing call, tasuki doesn't repeat it and stops with the failure "Outcome unknown" (`unknown-outcome`). Check the other side, and trigger the event again only if it didn't go through
- Don't rotate secrets such as `WF_*` while a run is in progress (the old value can show up in the history)
- The result of one step can be up to 1 MB. A larger one fails that step
- **Raw, unmasked values stay on Cloudflare**, visible as step output on the Workflows dashboard (for 3 days after the run on the free plan). Don't use it for workflows whose HTTP responses contain secrets
- It uses more steps (the number of saved steps + 4 per run; each `approval` counts as 3). The free plan allows 3,000 steps a day
- Before going back to a tasuki version without this feature, make sure no instance is waiting

How it works is described in the [design notes](design/durable-steps.ja.md) (Japanese).

## Limits

- Set `timezone` on scheduled workflows. Workers run in UTC, so the build stops when it is missing. Cron expressions can't include seconds, because the Worker only wakes up every minute
- A run can take up to 6 hours (with saved steps, each step can). If it is cut off, it isn't run again and the history records it as failed (`onError` does not run). Restarting the instance from the Cloudflare dashboard doesn't run it either; trigger a new event instead
- A mark that the run has started stays in D1 for 40 days. If the mark can't be written, the run doesn't start and the history records it as failed (only the `run.interrupted` log remains if D1 is down entirely)
- The same event or scheduled run starts only one Workflows instance. Once Cloudflare forgets the instance ID (3 days after it finishes on the free plan), the same event still doesn't run again while the mark above exists (the old result stays, and a `run.interrupted` log appears)
- The limit on runs triggered by other bots (5 per minute) is approximate, because Cloudflare counts it per location
- `LLM_MAX_CONCURRENCY` applies within a single run only, since each run executes separately. To limit all runs together, add `"LLM_SHARED_CONCURRENCY": "2"` or `"LLM_DAILY_BUDGET_USD": "5"` to `vars` in `wrangler.jsonc`. The records go in the same D1 database, so nothing else needs setting up (see [LLM limits](../README.md#llm-limits))
- If a result is too large for one D1 row (2 MB), its inputs and outputs are dropped and only the outcome is kept
- The free plan allows 10 ms of CPU time and 50 outgoing requests per invocation; move to the paid plan if runs fail because of it

## Troubleshooting

| Symptom                                           | What to check                                                                                                                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The build stops with `Fetching repository failed` | The repository isn't empty, and Cloudflare has been given access to it on GitHub                                                                                                     |
| The Request URL doesn't become Verified           | Send an unsigned POST to `/slack/events`. A 503 means the secret hasn't reached the Worker. A 401 means it has, so check the Signing Secret value                                    |
| A secret you added doesn't arrive                 | It isn't in the build variables (the running Worker never sees those), and its type isn't "Text" (the next deploy removes it)                                                        |
| The UI returns 503                                | `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is missing or invalid, or the Access keys can't be fetched because of a wrong team name or a temporary outage (the Worker logs show the reason) |
| The UI returns 403 after signing in               | `ACCESS_AUD` or another value is wrong, or Access isn't protecting this URL                                                                                                          |
