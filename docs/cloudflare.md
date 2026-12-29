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

1. Put the settings below in `pnpm-workspace.yaml`, then run `pnpm add -D wrangler` (without them pnpm stops because of unapproved build scripts)

   ```yaml
   allowBuilds:
     esbuild: false
     workerd: false
     sharp: false
   ```

2. Copy [`wrangler.example.jsonc`](../apps/cloudflare/wrangler.example.jsonc) to `wrangler.jsonc`
3. Add the `scripts` to `package.json`

   ```json
   { "scripts": { "dev:cf": "wrangler dev", "deploy": "wrangler deploy" } }
   ```

4. Add `.wrangler/` and `.dev.vars` to `.gitignore`
5. Check it with `pnpm run deploy --dry-run`. It deploys nothing and stops if a definition is invalid
6. Commit everything, including the lockfile, and push to GitHub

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

1. Copy [`slack-app-manifest.yaml`](../slack-app-manifest.yaml) and change it as follows

   - Set `settings.socket_mode_enabled` to `false`
   - Add `settings.event_subscriptions.request_url` with `https://<Worker URL>/slack/events`
   - Replace `slash_commands` with your workflows' commands, and give each one the same URL as its `url`

2. On [Slack API](https://api.slack.com/apps), choose "Create New App" → "From an app manifest", paste it and install the app to your workspace
3. In the Worker's "Settings" → "Variables and Secrets", add these with the type "Secret" and deploy

   | Name                   | Value                                                          |
   | ---------------------- | -------------------------------------------------------------- |
   | `SLACK_SIGNING_SECRET` | The Signing Secret under "Basic Information"                   |
   | `SLACK_BOT_TOKEN`      | The Bot User OAuth Token (`xoxb-`) under "OAuth & Permissions" |
   | `ANTHROPIC_API_KEY`    | Only if you use `llm` steps                                    |
   | `WF_*`                 | Only if your workflows read them                               |

4. Under "Event Subscriptions" in the Slack app, check that the Request URL is Verified. If it isn't, press "Retry"
5. Invite the app to the channels you use and try a workflow

If you also run `pnpm dev` locally in the same channels, use separate apps for local and production. An app switched to HTTP can't be received over Socket Mode.

## 4. Add the UI (optional)

You can deploy a view-only UI for definitions and run history as a separate Worker. It can't edit or test-run anything. Only people who sign in through [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) can open it, and the Worker also verifies the Access JWT, so nothing is exposed if Access is turned off by mistake.

1. Copy [`wrangler.studio.example.jsonc`](../apps/cloudflare/wrangler.studio.example.jsonc) to `wrangler.studio.jsonc`, and set `database_id` to the ID of the receiver's D1 database (under "D1" → `tasuki` in the Cloudflare dashboard)
2. Add `"deploy:studio": "wrangler deploy -c wrangler.studio.jsonc"` to the `scripts` in `package.json` and push
3. Connect the same repository again as in "2. Connect GitHub and deploy", with the Worker name `tasuki-studio`, the deploy command `pnpm run deploy:studio` and the preview command `pnpm run deploy:studio --dry-run`. Opening it returns 503 at this point
4. In this Worker's "Access" tab, choose "Protect this Worker behind Access" → "All traffic", allow only the people who may see it, and press "Apply Access"
5. Set these two in `wrangler.studio.jsonc` and push. Neither is a secret

   | Name                 | Value                                                                                                                                           |
   | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
   | `ACCESS_TEAM_DOMAIN` | `https://<your team>.cloudflareaccess.com`                                                                                                      |
   | `ACCESS_AUD`         | The Application Audience (AUD) Tag, in Zero Trust under "Access controls" → "Applications" → "Edit" on this application → "Additional settings" |

6. Open the Worker's URL and check that the UI appears after you sign in, and that a private window stops at the sign-in page

## Day to day

- Both Workers bundle the definitions. Changing `workflows/` and pushing to main redeploys both
- To update tasuki, put the new tarball in `vendor/` under a different file name, change the path in `package.json` and run `pnpm install`
- To try the Workers environment locally, put the secrets in `.dev.vars` and run `pnpm dev:cf`

## Limits

- Set `timezone` on scheduled workflows. Workers run in UTC, so the build stops when it is missing. Cron expressions can't include seconds, because the Worker only wakes up every minute
- A run can take up to 6 hours. If it is cut off, the history records it as failed (`onError` does not run)
- The limit on runs triggered by other bots (5 per minute) is approximate, because Cloudflare counts it per location
- `LLM_MAX_CONCURRENCY` applies within a single run only, since each run executes separately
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
