# tasuki

[![CI](https://github.com/tkwsa/tasuki/actions/workflows/ci.yml/badge.svg)](https://github.com/tkwsa/tasuki/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Demo](https://img.shields.io/badge/demo-tasuki.tkwsa.dev-orange)](https://tasuki.tkwsa.dev/demo/)

English | [日本語](README.ja.md)

Slack workflows whose steps hand their results to the next, like the _tasuki_ sash that runners pass along in an ekiden relay.

tasuki runs workflows defined in YAML on a Slack app, with a browser UI to view, edit and test-run them. Run it on your own machine, or keep it running on Cloudflare Workers or a server.

- Each workflow is one file in `workflows/*.yaml`. Saving in the UI rewrites that file
- By default tasuki connects to Slack over Socket Mode, so no public URL is needed (it can also receive requests over the HTTP Events API)
- The UI and test runs work without Slack tokens

## Trying it locally

Requires Node.js 24 or later and pnpm. No Slack tokens are needed.

```sh
git clone https://github.com/tkwsa/tasuki.git
cd tasuki
pnpm install
pnpm dev               # http://127.0.0.1:3000
```

The UI lets you view and test-run the samples in `workflows/`. To look around without installing anything, open the [demo](https://tasuki.tkwsa.dev/demo/).

## Using it in your own repository

Your repository holds only workflows and settings. tasuki is not on a registry yet, so build a tarball in the tasuki repository and install that.

1. In the tasuki repository, build the tarball (written to `apps/cli/tasuki-<version>.tgz`)

   ```sh
   pnpm pack:cli
   ```

2. Create your repository next to it, put the tarball inside and install it

   ```sh
   mkdir ../my-workflows && cd ../my-workflows
   git init
   pnpm init
   mkdir vendor
   cp ../tasuki/apps/cli/tasuki-0.1.0.tgz vendor/
   pnpm add ./vendor/tasuki-0.1.0.tgz
   ```

3. Add the files you need: a sample workflow (`workflows/hello.yaml`), `scripts`, `.gitignore`, a Slack app manifest and `.env.example`. Existing files are never overwritten; `package.json` and `.gitignore` only get what is missing. The generated comments and messages are in Japanese

   ```sh
   pnpm exec tasuki init
   ```

4. Start it with `pnpm dev` and open http://127.0.0.1:3000. Add your own workflows to `workflows/` (see "[Writing workflows](#writing-workflows)")

To set environment variables, copy `.env.example` to `.env`.

- `tasuki dev` and `tasuki start` use `workflows/` and `.env` in the folder where you run them. The variables are the same as in `.env.example`
- `tasuki dev` also watches `workflows/` and re-registers scheduled runs when you edit a file directly. With `tasuki start`, restart it after such an edit (saving in the UI works with either)
- Commit the tarball too; a path outside the repository doesn't exist for other people or CI

### Updating tasuki and going back

1. Put the new tarball in `vendor/` under a **different file name** (for example `tasuki-0.1.0-<commit>.tgz`; with the same name, the new contents may not be installed)
2. Change the path of `tasuki` in `package.json` and run `pnpm install`
3. Start `pnpm dev`, check that no definition shows an error, and test-run the workflows you use. If you run on Cloudflare, also run `pnpm run deploy --dry-run`
4. Commit the tarball, `package.json` and the lockfile together

To go back, `git revert` that commit, run `pnpm install` and restart (on Cloudflare, push). Definitions live in `workflows/`, so replacing tasuki never rewrites them.

- tasuki is still 0.x, so the definition format isn't guaranteed to stay compatible. A definition the installed version can't read shows an error in the UI, and on Cloudflare it stops the deploy. Locally or on your own server, only that definition stops running while the others keep going, so check the UI
- A definition that uses something added in a newer version (a step type or a field) can't be read by the older version, or the field is ignored. Go back with the definitions too
- Files created by `tasuki init` (such as `wrangler.jsonc` and the Slack app manifest) don't change when you update. If a newer version needs more settings, add them yourself
- Replacing tasuki keeps the run history (except with `RUNS_DB=memory`)

## Connecting to Slack

1. On [Slack API](https://api.slack.com/apps), choose "Create New App" → "From an app manifest" and paste [`slack-app-manifest.yaml`](slack-app-manifest.yaml); in your own repository, use the one `tasuki init` created and list your commands under `slash_commands`
2. Under "Basic Information" → "App-Level Tokens", create a token (`xapp-`) with `connections:write` and set it as `SLACK_APP_TOKEN` in `.env`
3. Install the app to your workspace and set the Bot User OAuth Token (`xoxb-`) from "OAuth & Permissions" as `SLACK_BOT_TOKEN` in `.env`
4. Invite the app to the channels you use, then restart `pnpm dev`

Slash commands must also be registered on the Slack side. When a workflow adds a command, add it to the manifest too and update the app.

When Slack resends an event, each workflow still runs only once for it (events are recognized by their ID). Over HTTP, tasuki answers with an error if it can't queue an event, so Slack's resend runs it. Socket Mode acknowledges first, so an event that couldn't be queued isn't resent. Slash commands can't rely on resends, so the person who typed the command is told when it couldn't be queued.

## Keeping it running

tasuki answers Slack only while `pnpm dev` is running. To keep it running, pick one of these:

| Where              | Choose it when                                                                                   | Guide                                        |
| ------------------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Cloudflare Workers | You don't want to manage a server. Pushes deploy it, and only people who sign in can open the UI | [docs/cloudflare.md](docs/cloudflare.md)     |
| Your own server    | You have a server that stays up, or a container platform such as Cloud Run                       | [docs/self-hosting.md](docs/self-hosting.md) |

How duplicates are prevented, and what happens when a run is cut off, depends on where it runs. Read [what each setup guarantees](docs/guarantees.md) before you choose.

## Samples

These are in `workflows/`, in Japanese. The [demo](https://tasuki.tkwsa.dev/demo/) runs nearly the same ones in English.

| Definition         | Started by                             | Shows                                                                                                                               |
| ------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `hello`            | A message                              | The smallest workflow: a reply in the thread                                                                                        |
| `ask`              | A mention                              | Sending back the text it received                                                                                                   |
| `github-status`    | `/gh-status`                           | Fetching over HTTP and posting, with `onError` to report a failure                                                                  |
| `daily-report`     | 9:00 on weekdays                       | A scheduled run. Change `channel` to your own                                                                                       |
| `github-incidents` | `/gh-incidents`                        | Shaping data with `filter` and `loop`, then summarizing it with `llm`                                                               |
| `recent-incidents` | `/gh-recent`                           | Calling `latest-incidents` with `workflow`, which sorts and limits with `list`                                                      |
| `alert-triage`     | A monitoring tool's Slack notification | Having `llm` read bot posts that start with `[ALERT` or `[FIRING`. Change `pattern` to match your notifications                     |
| `ci-failure`       | A GitHub webhook                       | Collecting the failed GitHub Actions jobs with `http` and `loop`, having `llm` read them, and posting. Change both `channel` values |

By default, test runs call nothing external.

- `alert-triage` runs to the end without an API key or any cost
- Those starting with `github-`, `recent-incidents` and `ci-failure` get an empty `http` response, so they end early or fail. Pin the output of the step whose response is needed, or switch to real calls (for `github-incidents` and `ci-failure`, that also costs Claude API usage). The sample input of `ci-failure` names a made-up repository, so for real calls, replace the value of `payload` in the input with the payload shown for a real delivery on GitHub
- In the demo, simulated responses are returned, so all of them run to the end

## Writing workflows

```yaml
id: github-status # must match the file name (github-status.yaml)
name: GitHub status
description: optional
trigger:
  type: command
  command: /gh-status
steps:
  - id: fetch
    type: http
    url: https://www.githubstatus.com/api/v2/status.json
  - id: compose
    type: template
    text: "GitHub: {{ steps.fetch.body.status.description }}"
  - id: post
    type: slack.post
    text: "{{ steps.compose.text }}"
```

### Triggers

| type       | Fields                                                | Runs when                                                       | Values available in templates                                                                  |
| ---------- | ----------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `command`  | `command`                                             | A slash command is used                                         | `trigger.user` `trigger.channel` `trigger.command` `trigger.text`                              |
| `message`  | `pattern` (regular expression) `bots` (default false) | A message's text matches the pattern                            | `trigger.user` `trigger.channel` `trigger.text` `trigger.ts` (`trigger.bot` for posts by bots) |
| `mention`  | `pattern` (optional) `bots` (default false)           | The app is mentioned (the text has the leading mention removed) | Same as above                                                                                  |
| `schedule` | `cron` `channel` `timezone` (optional)                | At the cron time                                                | `trigger.channel` `trigger.firedAt`                                                            |
| `webhook`  | `provider` (`github`) `secretEnv` `events` (optional) | A signed delivery arrives at `/webhooks/<workflow id>`          | `trigger.provider` `trigger.event` `trigger.action` `trigger.delivery` `trigger.payload`       |

### Steps

Steps run from top to bottom. If one fails, the rest don't run.

| type         | In n8n terms                                 | Fields                                                                                                                                                                  | Output                                                                                                                      |
| ------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `template`   |                                              | `text`                                                                                                                                                                  | `{ text }`                                                                                                                  |
| `http`       | HTTP Request                                 | `url` `method` (default GET) `headers` `body` `sendInTest` (default false) `crossOriginRedirects` (default false)                                                       | `{ status, ok, body }`. A JSON body becomes an object. 4xx/5xx fail the step                                                |
| `slack.post` | Slack                                        | `text` `channel` (default: the trigger's channel) `thread` (true replies in the trigger's thread)                                                                       | `{ channel, ts }`                                                                                                           |
| `set`        | Edit Fields (Set)                            | `values` (strings inside are rendered as templates)                                                                                                                     | The rendered `values`                                                                                                       |
| `filter`     | Filter                                       | `condition`                                                                                                                                                             | `{ passed }`. If false, the remaining steps are skipped and the run ends (not a failure)                                    |
| `loop`       | Loop Over Items                              | `items` (a template that yields an array) `steps` (steps to run for each item)                                                                                          | An array of `{ <inner step id>: output }`, one per item                                                                     |
| `wait`       | Wait                                         | `seconds` (up to 3600)                                                                                                                                                  | `{ waitedSeconds }`                                                                                                         |
| `approval`   | Wait (Send and Wait for Response)            | `text` (up to 3000 characters) `channel` `thread` (both as in `slack.post`) `approvers` (user IDs who can press, up to 20) `timeoutMinutes` (default 1440, up to 10080) | `{ decision, user, channel, ts }`. If rejected or expired, the remaining steps are skipped and the run ends (not a failure) |
| `llm`        | AI (Anthropic)                               | `prompt` `system` `model` (default claude-opus-5-5) `maxTokens` (default 4096) `effort` `timeoutSeconds` (default 60) `maxRetries` (default 1)                          | `{ text, model, stopReason, usage }`                                                                                        |
| `fail`       | Stop and Error                               | `message`                                                                                                                                                               | None. Fails the run with the rendered `message` and skips the rest                                                          |
| `list`       | Sort / Limit / Remove Duplicates / Split Out | `items` (a template that yields an array) `unique` `sort` `limit` `pluck` (at least one)                                                                                | The transformed array                                                                                                       |
| `workflow`   | Execute Workflow                             | `workflow` (the id of the workflow to call) `input` (the value that becomes the called workflow's `trigger`)                                                            | The called workflow's `{ <step id>: output }`. Fails if the called workflow fails                                           |
| `datetime`   | Date & Time                                  | `value` (ISO 8601 or UNIX seconds; now if omitted) `add` (`days` `hours` `minutes` `seconds`) `timezone` (default UTC)                                                  | `{ iso, unix, timezone, date, time, datetime, year, month, day, hour, minute, second, weekday }`                            |

Under `onError` you can list steps that run only when one of the `steps` fails (like n8n's Error Workflow). Besides the outputs of `steps`, they can read `{{ error.stepId }}` (the step that failed) and `{{ error.message }}` (the reason).

```yaml
onError:
  - id: report-failure
    type: slack.post
    channel: C0123ALERT
    text: "{{ error.stepId }} failed: {{ error.message }}"
```

- If `onError` fails, the run's result is still the original failure (the results of `onError` appear in a separate table on the run page)
- Step ids must not overlap between `steps` and `onError`
- The `onError` of a workflow called by a `workflow` step doesn't run. A failure in the called workflow becomes a failure of the caller, so handle it in the caller's `onError`
- So that `onError` can still report a run stopped by the step limit (1000 steps), its steps are counted afresh. `llm` calls are not counted afresh; they are counted together with `steps` (in a run that failed on the `llm` limit, `llm` steps in `onError` also fail)
- When a run started from a slash command fails and every `onError` step succeeds, tasuki doesn't send the user the failure reply that only they can see (it does if `onError` fails)

Any step can have an `if` condition. If it is false, only that step is skipped and the following steps continue (like n8n's IF).

```yaml
- id: notify
  type: slack.post
  text: There are {{ steps.fetch.body.failed }} failures
  if:
    value: "{{ steps.fetch.body.failed }}"
    gt: 0
```

A condition (`if`, or `condition` in `filter`) renders `value` as a template and compares the resulting string with one comparison.

| Comparison            | True when                                                                            |
| --------------------- | ------------------------------------------------------------------------------------ |
| `equals` `notEquals`  | The strings are equal / different (the other side can use templates too)             |
| `contains`            | The string contains the text                                                         |
| `matches`             | The string matches the regular expression                                            |
| `gt` `gte` `lt` `lte` | Greater / greater or equal / less / less or equal as numbers (fails if not a number) |
| `exists`              | `true`: not empty; `false`: empty (a missing value or null is also empty)            |

To combine conditions, list them under `all:` (every one) or `any:` (at least one).

- In `set` and in `loop`'s `items`, a string that is a single `{{ }}`, such as `"{{ steps.fetch.body.items }}"`, keeps the array, object or number as it is instead of becoming a string
- Steps inside a `loop` can use `item` (the current item) and `index` (from 0), and can read the outputs of outer steps. When a `filter` inside is false, only that item stops and is left out of the output. `loop` can't be nested. One loop handles up to 100 items
- Step ids must be unique across the whole workflow, including steps inside `loop`
- `list` applies, in this order: remove duplicates (`unique`) → sort (`sort`) → limit the count (`limit`) → pick values (`pluck`). `unique: true` compares the items themselves; a path (such as `user.id`) compares that value, and the first occurrence is kept. Items without a value at the `unique` path all count as the same "no value", so only one of them is kept. `sort` takes `by` (the item itself if omitted) and `order` (`asc` / `desc`, default `asc`); numbers are compared by size and everything else as strings, with numbers before strings. Items without a value go last in either order. One step handles up to 10000 items
- `workflow` can call only saved workflows with valid definitions. The called workflow's trigger isn't used; it runs from the top with `input` as its `trigger` (to omit the `slack.post` channel there, pass `channel` in `input`). In a test run, the called workflow is a dry run too. Calls that loop back, including to the workflow itself, fail, and calls can be nested up to 5 levels. The `llm` call limit counts the called workflows too
- One run can execute up to 1000 steps, including steps inside `loop` and in workflows called by `workflow` (steps skipped by `if` don't count). Calling `workflow` inside `loop` multiplies the count, so the step that goes over the limit fails. `onError` is counted separately from `steps`
- `datetime`'s `add` adds elapsed time, so across a daylight saving change the calendar time is off by an hour. `value` is ISO 8601 with an offset (`2026-12-16T09:00:00+09:00`; `Z` works too) or UNIX seconds (digits only; Slack's `ts` format also works). A date and time without an offset would be read in the server's time zone and shift, so it fails. To pass the result of an earlier `datetime`, use its `iso`
- If a workflow that runs long because of `wait` or `llm` is started from a slash command, the failure notice may not arrive (the URL used to reply to the command expires after 30 minutes). Use long waits with scheduled or message triggers
- `approval` posts a message with "承認" (approve) and "却下" (reject) buttons and waits for a press. Once decided, the buttons are replaced by who pressed. Pressing twice continues the run only once
  - Without `approvers`, anyone who can see the message can press. Always set it before an important action
  - Turn on "Interactivity" in the Slack App ([steps](docs/guarantees.md#waiting-for-approval)). Without it, presses don't arrive and the step expires
  - It can't be used in a workflow that has `loop`, `workflow` or `onError`, called from another workflow, or used with a separate Worker
  - A test run doesn't wait and continues as if approved
- Don't put `{{ env.* }}` in an `llm` prompt. If the reply changes its form, it won't be masked and will remain in Slack and in the run results
- `llm` calls the Claude API. Authenticate with `ant auth login` (sign in in the browser) or the `ANTHROPIC_API_KEY` environment variable. When a request is declined for safety reasons, tasuki continues with the API's default fallback model. If that is declined too, the step fails
- If an `llm` reply is cut off by `maxTokens`, the step fails (cut-off text is not posted). `timeoutSeconds` is the limit for each attempt; with retries, a call can take about (`maxRetries` + 1) times as long, plus the wait before each retry (for rate limits, the number of seconds the API specifies). During that time it keeps one of the concurrency slots described below. A reply cut off by the context window limit also fails
- `llm` calls are limited by count, concurrency, tokens and an estimated daily budget (see [LLM limits](#llm-limits) below)

`{{ path }}` in a string is replaced with the value from `trigger.*`, `steps.<step id>.*` or `env.*`.

- When embedding Slack input in a URL or JSON, escape it with a filter. `{{ trigger.text | url }}` is for URLs and `{{ trigger.text | json }}` gives a JSON value (with quotes). Embedded as is, the input could rewrite the query or the JSON
- Don't write API tokens and the like in YAML. Put them in environment variables starting with `WF_` and read them with `{{ env.WF_API_TOKEN }}`. Variables without the `WF_` prefix (such as the Slack tokens) can't be read. Values of 4 or more characters are shown as `***` in the run results and logs
- Messages with a subtype, such as edits, deletions and thread replies also sent to the channel, don't trigger workflows (except `bot_message`, posts by bots such as webhooks)
- Posts by bots (such as alerts from monitoring tools) don't trigger workflows by default. Add `bots: true` to a `message` / `mention` trigger to allow them; `trigger.bot` then holds the posting bot's id. tasuki's own posts never trigger workflows, regardless of `bots`, to prevent infinite loops. However, a `bots: true` workflow that posts to the same channel through a webhook or another bot isn't recognized as its own post and could loop. So runs started by bot posts are limited to 5 per minute for each pair of workflow and channel (the rest don't start and are logged)
- For posts by bots, the `message` pattern is matched against the text joined with the pretext / title / text of its attachments (or the fallback if those are missing), because alerts often have empty text with everything in attachments. `trigger.text` is this joined text too. Posts by people and `mention` still use only the text

### LLM limits

Set these with environment variables. An invalid value stops startup (on Cloudflare, it fails the run).

| Variable                 | Default        | Meaning                                                                                                                                                                   |
| ------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LLM_MAX_CALLS_PER_RUN`  | 20             | Calls allowed in one run, including inside `loop` and called workflows. SDK retries aren't counted                                                                        |
| `LLM_MAX_TOKENS_PER_RUN` | none           | Tokens allowed in one run (input plus output)                                                                                                                             |
| `LLM_MAX_CONCURRENCY`    | 4              | Calls running at once in one process (on Cloudflare, within a single run)                                                                                                 |
| `LLM_SHARED_CONCURRENCY` | none           | Calls running at once overall                                                                                                                                             |
| `LLM_DAILY_BUDGET_USD`   | none           | **Estimated** overall budget per UTC day, in dollars                                                                                                                      |
| `LLM_MAX_WAIT_SECONDS`   | 300            | How long to wait for a free slot before failing without calling. Up to 86400. Counted separately for the process and overall limits, and not included in `timeoutSeconds` |
| `LLM_PRICES`             | built-in table | Prices for the budget, in dollars per million tokens, such as `{"claude-opus-5-5": {"input": 4, "output": 20}}`. Only the models you list are replaced                    |

"Overall" means everything that shares the same records: on Cloudflare, every run using the same D1 database; on your own server, the processes using the same `RUNS_DB` file. Machines with separate files don't share limits. These limits aren't available when `RUNS_DB` is Firestore, and setting them there stops startup.

**The estimated budget is not a cap on your bill.** To cap actual spending, set a limit in the Claude Console as well.

- Each call reserves a high estimate first, then corrects it with the actual token counts. The reservation treats every byte of input as a token and assumes the full `maxTokens` and every retry are used. When little budget is left, a call that would have fit can still be stopped
- Timeouts, 5xx errors and cancelled calls may have been billed, so they keep the reserved amount. Calls rejected with a 4xx, or never sent because credentials are missing, count as 0
- Reservations use the price of the model you asked for. If it declines for safety reasons and another model answers, both can be billed, so the cost can exceed the reservation (the correction includes the declined attempt)
- The corrected amount can be too low when an attempt before an SDK retry was billed, or when surcharges outside the price table apply
- A model missing from the price table isn't called, because its budget can't be checked. Add it to `LLM_PRICES`. If the model that answered is missing, the reserved amount stays and `llm.price_unknown` is logged
- Waiting calls check for a free overall slot every 1 to 10 seconds, so the first to wait isn't always the first to go
- If a Worker crashes, its slot frees up when it expires: (`timeoutSeconds` + 60 seconds) times the number of attempts, plus 30 seconds. The reserved amount stays
- If the records can't be reached, the step fails without calling. If only the final correction fails, the result is still used and `llm.settle_failed` is logged
- Simulated runs (tests that call nothing external) use no overall slots or budget. Their calls still count toward the per-run limit
- The reason for a failure is in `failure`, on the step in the history and in `run.finished`: `llm-calls` and `llm-tokens` (per-run limits), `llm-wait` (no free slot in time), `llm-budget` (daily budget), `llm-limit-unavailable` (records unreachable), or `llm-api` (the call failed, was refused or was cut off)

### HTTP redirects

`http` steps follow redirects only within the same origin (same protocol, host and port), up to 5 times. A response that leads to another origin fails the step, and the error shows the origin it leads to (not the path or query, which can contain secrets). Look up the destination, for example in a browser, and change the URL to it, or, if the destination changes every time as with file downloads, add `crossOriginRedirects: true` to the step.

- Even with `true`, only the `Accept`, `Accept-Language` and `User-Agent` headers go to another origin. Neither `Authorization` nor custom headers such as `X-API-Key` are passed on
- Only GET is sent to another origin. POST and the like are followed only when a 303 (or, for POST, a 301 / 302) turns them into GET, and the body isn't passed on. To write to the destination too, use a separate step
- A redirect from https to http is never followed, even with `true`
- Earlier versions followed redirects to other origins. URLs that redirect elsewhere, such as `http://` ones or ones missing `www`, now fail, so change them to the final URL when you update. Without `HTTP_ALLOWED_HOSTS`, the number of redirects followed also went down from 20 to 5

### Limiting where HTTP steps can connect

By default, `http` steps can send anywhere. If a workflow puts Slack input or the like into a URL, set the destinations you allow with `HTTP_ALLOWED_HOSTS`. Anything else fails, in live runs and in test runs (even when the request wouldn't be sent).

```bash
HTTP_ALLOWED_HOSTS="api.github.com, *.example.com, http://internal.example:8080"
```

- Entries mean https on the default port unless you say otherwise. Write http or another port as shown above. `*.example.com` covers subdomains only, not `example.com` itself
- Each redirect is checked too. Moving to another origin needs `crossOriginRedirects`, even when that destination is listed here
- Only the name in the URL is checked, not the IP address it resolves to. If someone else can change the DNS of an allowed name, block it at the network level as well. The same goes for environments where people you don't trust can edit workflows
- Responses over 10 MB fail even without an allowlist. Change the limit with `HTTP_MAX_RESPONSE_BYTES`
- It doesn't apply to `llm` or `slack.post`

### Receiving webhooks (GitHub)

Workflows with the `webhook` trigger are started by deliveries from other services. GitHub is the only provider for now.

```yaml
trigger:
  type: webhook
  provider: github
  events: [push, issues.opened] # optional; omit to receive every event
  secretEnv: WEBHOOK_SECRET_GITHUB # the environment variable holding the webhook secret
```

1. Set `WEBHOOK_PORT` (and `WEBHOOK_HOST`, default 127.0.0.1) to open the receiver. Deliveries go to `/webhooks/<workflow id>`
2. In the GitHub repository settings, add a webhook with that URL, content type `application/json`, and the same secret as `WEBHOOK_SECRET_GITHUB`

- Deliveries whose `X-Hub-Signature-256` doesn't match are rejected with 401, and a workflow whose secret variable isn't set never runs (503)
- `ping` and events not listed in `events` are answered with 202 without running anything. `events` takes an event name (`issues`) or an event plus action (`issues.opened`)
- Bodies over 512 KB are rejected (the payload travels inside the job, and a Cloud Tasks task is limited to 1 MB). `WEBHOOK_PORT` must differ from the UI's `PORT` and `SLACK_PORT`
- Put the secret in an environment variable starting with `WEBHOOK_SECRET_`. It is used only to check signatures, and templates can't read it. Names starting with `WF_` still work, but any workflow's templates can read those as `{{ env.WF_... }}`, so moving to `WEBHOOK_SECRET_` is better
- Each delivery (`X-GitHub-Delivery`) runs only once. GitHub's "Redeliver" keeps the same ID, so it runs a delivery that couldn't be queued, but not one that already ran (even if it failed). To run it again, trigger a new event. How long a delivery is remembered depends on where you run tasuki ([your own server](docs/self-hosting.md), [Cloudflare](docs/cloudflare.md))

## Logs

Each event is one line. `jobId` (receiving and queueing) and `runId` (the run and its history) hold the same value, so one ID follows an event from arrival to the end of the run.

| `event`                                 | Meaning                                                                                                                                                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `job.queued`                            | A received event was queued                                                                                                                                                                                          |
| `job.duplicate` / `job.already_ran`     | The same event arrived again, so it didn't run                                                                                                                                                                       |
| `job.enqueue_failed`                    | It couldn't be queued. Slack resends it over HTTP, and scheduled runs are tried once more (a later `job.queued` with the same ID means it was queued)                                                                |
| `job.throttled`                         | Too many runs triggered by a bot's posts, so it didn't run                                                                                                                                                           |
| `job.version_changed`                   | The definition changed after the job was queued (warn). `queuedVersion` is the version when it was queued, `version` the current one                                                                                 |
| `run.started` / `run.finished`          | The start and end of a run. When `status` is `failed`, `stepId` and `error` say why, and `failure` gives the kind of `llm` failure                                                                                   |
| `run.history_failed`                    | The run finished but couldn't be saved to the history. `status` is the run's result                                                                                                                                  |
| `run.interrupted`                       | The run was cut off partway. Whether its posts and other side effects went out is unknown, so it isn't run again automatically                                                                                       |
| `approval.received`                     | An approval button was pressed and passed to the run. Only the first press counts, so see `approval.decided` for the decision                                                                                        |
| `approval.decided`                      | Approved, rejected or expired. Has `decision` and `user`                                                                                                                                                             |
| `approval.denied` `approval.too_late`   | Pressed by someone not in `approvers` / pressed when nothing was waiting. Neither runs anything                                                                                                                      |
| `approval.unavailable`                  | This setup can't run `approval`, or can't keep waiting                                                                                                                                                               |
| `approval.reply_failed`                 | The reply to the person who pressed couldn't be sent                                                                                                                                                                 |
| `job.claim_failed`                      | tasuki couldn't check whether this job had already run. With `RUNS_DB` on Firestore or a separate Worker, it doesn't run and waits for the queue to resend it (`QUEUE=memory` doesn't resend, so that event is lost) |
| `job.state_failed` / `job.sweep_failed` | The job's state couldn't be written / interrupted jobs couldn't be looked up. The run's result isn't affected                                                                                                        |
| `state.not_shared`                      | On Cloud Run, `RUNS_DB` is still a file or memory (warn), so every instance keeps its own records                                                                                                                    |
| `llm.price_unknown`                     | The price of the model that answered is unknown (warn). The reserved amount stays; add the model to `LLM_PRICES`                                                                                                     |
| `llm.settle_failed`                     | An LLM slot couldn't be returned (warn). It frees up when it expires, and the estimate stays high                                                                                                                    |
| `job.reply_failed`                      | The failure couldn't be sent back to the person who typed the command                                                                                                                                                |
| `request.rejected`                      | Refused because the signature or token didn't match, or the secret is missing (with `SLACK_MODE=http` on your own server, signature mismatches appear in Bolt's log)                                                 |

- A failed live run is logged as an error (a failed test run as info). A `runId` with a start but no end was cut off partway
- The default is readable text. `LOG_FORMAT=json` writes one-line JSON, which services such as Cloud Logging can filter by field. On Cloudflare the default is JSON
- There are no fields for trigger input or step input and output, but values inside error messages (up to 500 characters) do appear. If a `fail` step's `message` contains `{{ trigger.text }}`, the post's text is logged
- `WF_` and `WEBHOOK_SECRET_` variables and the Slack, Anthropic and other tokens become `***` even inside error messages. Logs written directly by libraries such as Bolt aren't covered

### Definition versions

Every run records the version of the definition it used, in the history and in the logs (`version` in `run.started` / `run.finished`). For `workflow` steps, the version of the called workflow is recorded on the step.

- The version depends only on the YAML's content and equals `git hash-object workflows/<id>.yaml`. `git log --find-object=<version>` finds the commits that contain that definition (commit the files with LF line endings). The UI shows the first 7 characters, and the full value on hover
- **If the definition changes between receiving an event and running it, the run fails without doing anything** ("Definition changed" in the UI; for commands the user is told too). This avoids posting and the like without knowing which definition is used. The history then records the version from when the event was received. Trigger it with a new event to run the new definition (GitHub's "Redeliver" is the same delivery, so it won't run, and a scheduled run waits for its next time). To run the current definition anyway, set `RUN_OTHER_VERSION=true`
- Only the first workflow is checked. Workflows called by `workflow` steps use the definition at the time they run. Scheduled runs queued by your own server's cron or by Cloud Scheduler carry no version, so they use the current definition
- The UI shows the saved definition's version in the bar and each run's version in its result. A run of another version is pointed out and isn't shown on the graph. The same goes when you edit the definition during or after a test run; undo back to the definition that ran and the result appears again. Runs from before versions were recorded show "version not recorded" and still appear on the graph as before

## UI

The UI (Studio) is split into panes that can be resized and collapsed.

- Left: workflows and the next time of scheduled runs. With nothing open, the main area shows recent runs
- Center: the YAML editor. Definition errors are marked on their lines and listed below the editor (view only when `UI_READ_ONLY=true`)
- Right: the graph of the definition, from the trigger down through the steps. `loop` is drawn as a box holding its steps, and `onError` as a separate column. It follows the YAML as you type; while the YAML has errors it keeps the last valid graph. Click a node to jump to its line in the YAML. A step's `if` is shown as a condition, and `filter` says what happens when it is false. Run status is shown with a mark and text as well as color. Long workflows open at a readable size from the top, so pan to see the rest (or fit everything with the button at the bottom left)
- Editing from the graph: use + on a line to add a step there, or the box at the end of a column to add one at its end (including inside `loop` and `onError`). Drag a step to reorder it within its column (on phones and tablets, dragging pans the graph, so use the up and down buttons). Click a step to get a form for its type, fields and `if` on the far right, with buttons to move, duplicate and delete it. Below it are the step's status, input and output in the run shown on the graph (inside a `loop`, the item that failed, or the last one that ran). Fields that take templates can insert `{{ }}` for a value the step can read (the trigger input, outputs of earlier steps, `item` in a `loop`, and so on). Conditions in `if` and `filter` are edited by choosing how they combine (one, all, any) and how each value is compared. Every action only rewrites the YAML, keeping the comments, blank lines and style of everything it doesn't change (with some rare styles the indentation may be normalized, never the content; values with an anchor (`&`) can't be changed here because that would change every place that shares them), and the editor's undo (and ↶ ↷ in the bar) reverts it. While the YAML can't be read, the graph can't be edited and test runs are disabled
- Unreadable values: when moving, deleting or renaming a step leaves a `{{ steps.… }}` with nothing to read (or it points at a later step or inside another `loop`), the bar shows a count, the node a ⚠, and the YAML line a mark. Such values are just empty and the definition is still valid, so you can still save and run it
- Views: switch between Graph (graph and form), Split (everything) and YAML (editor only) in the bar
- On narrow screens such as phones, the list and the workflow are shown one at a time, with either Graph or YAML. A step's settings open below the graph only after you select its node
- Bottom: the trigger input for test runs, the test result, and recent runs of the workflow
- Test run: runs the unsaved definition (the saved one when `UI_READ_ONLY=true`) with any trigger input (JSON). `slack.post` shows the message instead of posting it, and `wait` doesn't wait. Choose in the bar what happens to `http` and `llm` (the choice is remembered in the browser)
  - **No external calls** (default): `http` isn't sent and returns `{ status: null, ok: true, body: null, dryRun: true }`, and `llm` isn't called and returns a fixed text. Nothing is billed. Because the output is empty, later steps that read it in `if` / `filter` / `loop` or in other URLs may behave differently than in a live run. Pin the output of steps whose content matters
  - **Real calls**: `http` actually sends only GET requests. POST and the like aren't sent (so that writes and notifications aren't triggered by trying things out; to send a step even in test runs, set `sendInTest: true`). Some APIs write or notify even on GET, so don't try such URLs. `llm` makes real requests. When that is billed, a note appears next to the button. Calling the API (`POST /api/test`) directly uses this mode unless you pass `"simulate": true`
- Run results: each step's status, time, input and output. For `loop`, the results for each item are shown too
- Testing and debugging: select a step in the graph to get "Test this step" (runs up to that step, using the last run's outputs for the steps before it; with real calls and no usable last run, the steps before it run too) and "Run until here" in the form on the far right. Write JSON under "Pinned output", or press "Pin the last run's output", and test runs use that value as the step's output instead of running it (write an external API's result by hand to mock it, or pin an LLM's reply and fix only the later steps). Pinned outputs are saved only in the browser and are never used in live runs
- Run progress: during a test run, each step's state (pending, running, waiting, succeeded, failed, skipped) streams into the graph, and the running step glows. `llm` replies appear as they are generated, with the elapsed time and (once done) the token counts. Pressing Stop, closing the page or moving to another one stops the test run there (the history records it as failed, and `onError` does not run)

Run history is saved to SQLite (`.tasuki/runs.sqlite`, change it with `RUNS_DB`), so it survives restarts. The UI lists the last 50 runs, and only the last 1,000 are kept. `RUNS_DB=memory` keeps it in memory only. With several Workers or on Cloud Run, [share it through Firestore](docs/self-hosting.md#sharing-state-through-firestore)

Edits made to the YAML directly in an editor take effect immediately for Slack and the UI. Only the scheduled run registrations are updated when saving from the UI, so restart after editing files directly (`tasuki dev` watches the folder and does this for you).

The UI has no authentication. By default it listens only on `127.0.0.1`. Don't make it reachable from other machines.

To manage definitions in a repository and change them only through pull requests, make the UI read-only with `UI_READ_ONLY=true`.

- Create and save actions are hidden, and create and save requests to the API are refused with 403. The editor is read-only
- Test runs are still available, but they use the saved definition, not the submitted one (so the UI can't be used to run arbitrary definitions). Only the trigger input can be changed
- Even read-only, there is no authentication, and it isn't meant to be exposed. Test runs with real calls actually execute the saved definition's `http` steps (GET and `sendInTest: true`) and `llm` steps, with the trigger input expanded into them. Even when read-only, don't make it reachable from other machines
- Since nothing is saved from the UI, scheduled run registrations don't change until you restart after pulling the repository changes (`tasuki dev` watches the folder, so there they change right away)

## Development

```sh
pnpm check       # Biome (format and lint)
pnpm typecheck
pnpm test
pnpm build:cli && pnpm test:cli    # build the package, install it in a temporary folder and start it
pnpm test:cloudflare  # run the same package in the local Workers environment
pnpm dev:trace   # pnpm dev, sending traces of its calls (see below)
pnpm dev:studio  # rebuild the UI into studio-dist/ whenever its files change
```

The server is Hono (a JSON API under `/api`), and the UI is a React app in `apps/studio/src/web/` (CodeMirror for the editor, React Flow for the graph), bundled into `studio-dist/` by `pnpm build:studio`. `pnpm dev` builds it first; `pnpm start` only serves what is already in `studio-dist/` (so production images don't need esbuild), so run `pnpm build:studio` before deploying. The browser demo runs the same UI against the API running inside the page.

The repository is a pnpm workspace with one package per part (see [docs/self-hosting.md](docs/self-hosting.md) to deploy them as separate services).

| Package           | What it holds                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `packages/core`   | Workflow definitions (schema), the engine, the definition store, run history and the job queues |
| `packages/llm`    | The Claude API client for `llm` steps and the concurrency limit                                 |
| `packages/gcp`    | Shared job state and run history on Firestore, and GCP access tokens                            |
| `apps/gateway`    | Receives Slack events, schedules and webhooks, and queues jobs                                  |
| `apps/studio`     | The UI: the JSON API (`src/server/`) and the React app (`src/web/`)                             |
| `apps/worker`     | Receives queued jobs and runs the workflows                                                     |
| `apps/site`       | The landing page and the in-browser demo                                                        |
| `apps/standalone` | Runs the Gateway, the Studio and the Worker in one process                                      |
| `apps/cloudflare` | The entry point that receives on Cloudflare Workers and runs on Workflows                       |
| `apps/cli`        | The `tasuki` command. Bundles all of the above into one package                                 |

### Watching its calls

`pnpm dev:trace` sends OpenTelemetry traces of the calls tasuki makes, such as those of `http` steps, to `localhost:4319`. Start [hotaru](https://github.com/tkwsa/hotaru) there first to see them as a graph. Change the destination in `tracing.env`. Requests that the UI and webhooks receive are traced too. Traces hold the host name and the URL of each call, including the ones Slack issues for replying to commands, so send them only to a place you trust.

### Landing page and demo

`apps/site/pages/` holds the landing page (in English) and `apps/site/src/demo/` holds a demo that runs entirely in the browser. The demo embeds `apps/site/src/demo/workflows/*.yaml` (English samples) and runs the real UI and engine in the browser with the UI in English (engine error messages stay in Japanese). Slack posts, HTTP and LLM calls return simulated replies and never leave the browser. Edits are kept only in memory and are lost on reload.

```sh
pnpm build:site   # write to site-dist/
pnpm dev:site     # build and serve at http://127.0.0.1:8000 (the demo is at /demo/)
```

To host it on Cloudflare Pages, set the build command to `pnpm build:site` and the output directory to `site-dist`. Pages inside the demo are addressed with the URL hash, as in `/demo/#/workflows/hello`, so no rewrite rules are needed on the host.
