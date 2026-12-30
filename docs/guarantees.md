# What each setup guarantees

English | [日本語](guarantees.ja.md)

tasuki can run in three setups, and each guarantees different things. In all of them, **Slack posts and other side effects are not guaranteed to happen exactly once**. A run that was cut off isn't run again on its own, as long as the record that it started (in `RUNS_DB` or D1) is kept.

## Comparison

|                                   | One process (`tasuki dev` / `tasuki start`)                                                                                                                       | Split into parts (Cloud Tasks and Firestore)                                                                                                                                                                                          | Cloudflare                                                                                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Guide                             | [Running on your own server](self-hosting.md)                                                                                                                     | [Running the parts separately](self-hosting.md#running-the-parts-separately)                                                                                                                                                          | [Running on Cloudflare](cloudflare.md)                                                                                         |
| Tested with                       | Automated tests                                                                                                                                                   | Automated tests and a server that imitates the API. **Not tried against the real Firestore**                                                                                                                                          | Automated tests and a local Workers environment                                                                                |
| Queue                             | Inside the process. Jobs that are only queued are lost when it stops                                                                                              | Cloud Tasks. Queued jobs are kept, and resent if they don't reach a Worker                                                                                                                                                            | Workflows. Queued jobs are kept as instances                                                                                   |
| Not running the same event twice  | For 7 days, while the `RUNS_DB` file is kept                                                                                                                      | For 40 days on every instance, with `RUNS_DB` on Firestore. **Without it, each instance only knows its own jobs, so an event can run twice**                                                                                          | For 40 days, using a mark in D1                                                                                                |
| Scheduled runs                    | A clock inside the process. Runs due while it is stopped are skipped                                                                                              | Cloud Scheduler (set `EXTERNAL_SCHEDULER=true` on the Gateway; otherwise its own clock runs too, and runs are duplicated)                                                                                                             | A Cron Trigger every minute                                                                                                    |
| Run history                       | The latest 1,000 runs in SQLite                                                                                                                                   | 90 days in Firestore (deletion needs the TTL setting)                                                                                                                                                                                 | The latest 1,000 runs in D1                                                                                                    |
| When a run is cut off             | Not run again. About 4 minutes after a restart, the history shows it as interrupted                                                                               | With Firestore, not run again. Once its 4-minute lease runs out, a running Worker records it in the history (at the next request or start under the Cloud Run default). **Without Firestore, a resend can run it from the beginning** | Not run again. The history records it as failed                                                                                |
| Resuming partway                  | No                                                                                                                                                                | No                                                                                                                                                                                                                                    | Workflows with `approval`, or with `DURABLE_STEPS=true` (experimental; not for workflows with `loop`, `workflow` or `onError`) |
| Waiting for approval (`approval`) | Only with a single process that stays up. If it stops while waiting, the run is cut off and a later press does nothing. Not available when `RUNS_DB` is Firestore | **No** (the Worker does not start if a definition has `approval`)                                                                                                                                                                     | Yes. Regardless of `DURABLE_STEPS`, it keeps waiting even if the Worker goes down                                              |
| Shared LLM limits                 | Yes, unless `RUNS_DB` is Firestore. Shared by processes that use the same file                                                                                    | **No** (tasuki won't start if they are set). Only the per-process and per-run limits apply                                                                                                                                            | Yes, across all runs that use the same D1 database                                                                             |

With `RUNS_DB=memory`, both the history and the records that prevent duplicates are lost on restart.

## What "succeeded" means

Success in the queue or the platform doesn't mean the workflow succeeded. When a step fails, tasuki records the result and finishes normally, so that a resend doesn't repeat side effects.

| Where you look                           | When the workflow failed                                                      |
| ---------------------------------------- | ----------------------------------------------------------------------------- |
| Cloud Tasks                              | The task succeeds, because the Worker answers 200                             |
| The Workflows dashboard on Cloudflare    | It shows Complete. Errored appears when the run was cut off or couldn't start |
| The tasuki UI and the `run.finished` log | `failed` with the reason. **Check the outcome here**                          |

A `run.interrupted` log means a run was cut off. `onError` doesn't run in that case, so watch for this log separately. On Cloudflare it also appears when a run stops before it starts (because of a wrong setting, for example) and when a delivery that already ran arrives again. The reason is in `error`.

## Running it again after a failure

1. In the history, see which steps finished
2. In any of these cases, check in Slack or the other service whether the action went through
   - The run is shown as interrupted
   - A `slack.post`, or an `http` step that writes (POST and so on), failed with a timeout, a connection error or a 5xx. It may have reached the other side
   - The outcome is shown as unknown (`unknown-outcome`). This appears only on Cloudflare, for workflows with `approval` or with `DURABLE_STEPS=true`; otherwise it looks like an ordinary failure
3. If it is safe to run again, **trigger a new event** (type the command again, post again and so on). It runs from the first step, so posts that already went out are repeated

While its record is kept, a run that has started doesn't run again through "Redeliver" on GitHub or "Restart" on Cloudflare. A run that stopped before it started may run on "Restart" once the cause is fixed. Using "Restart" and also triggering a new event would run it twice, so pick one.

## Templates for operations

All of these are in `workflows/` (in Japanese), and the [demo](https://tasuki.tkwsa.dev/demo/) runs English versions to the end. Change the channel and so on before use.

| Goal                                                     | Sample          | Change before use                                                                                                               |
| -------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Look something up with a command                         | `github-status` | `url` and the text in `compose`. Add the command to the Slack app                                                               |
| Post a report at a set time                              | `daily-report`  | `cron`, `channel` and the text in `compose`. Add `http` steps before it to collect data                                         |
| Collect webhook alerts and have Claude read them         | `ci-failure`    | Both `channel` values. Open the [webhook receiver](../README.md#receiving-webhooks-github) and send "Workflow runs" from GitHub |
| Have Claude read a monitoring tool's Slack notifications | `alert-triage`  | `pattern`, to match how the notifications start                                                                                 |

Before you rely on them:

- Add `onError` to workflows whose failures you want to hear about
- If you use Claude, set the [LLM limits](../README.md#llm-limits). The estimated budget doesn't cap your bill, so set a limit in the Claude Console too
- Webhooks and alerts can contain text written by outsiders. Post Claude's reply for people to read, and don't pass it straight to an `http` step that writes

## Waiting for approval

The `approval` step posts a message with buttons and waits for a press. One workflow can now investigate, let a person read the result, and continue once they approve.

```yaml
steps:
  - id: ask
    type: approval
    channel: C0123456789
    text: "Deploy {{ trigger.text }}?"
    approvers: [U0123456789]
    timeoutMinutes: 60
  - id: deploy
    type: http
    method: POST
    url: https://example.com/deploy
```

| What happened                                      | Result                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| Approved                                           | Goes on to the next step. Who pressed is in `{{ steps.ask.user }}` |
| Rejected or expired                                | Skips the rest and ends. Not a failure                             |
| Pressed by someone not in `approvers`              | Keeps waiting, and tells only that person                          |
| Pressed twice, or after the decision               | Only the first press counts                                        |
| The message couldn't be updated after the decision | The run continues. The buttons stay, but do nothing                |

To use it, turn on "Interactivity & Shortcuts" in the Slack App.

- Socket Mode: just turn it on. The manifest from `tasuki init` already has it on
- HTTP (your own server or Cloudflare): set "Request URL" to the same `https://<host>/slack/events` as events

Things to know:

- If the definition changes while waiting, the run continues with the definition it started with
- `onError` can't be used together with it. Check the history or logs for failures
- On Cloudflare, raw step values stay in Workflows (the notes in [Resuming partway](cloudflare.md#resuming-partway-experimental) apply)
- When you show text written by Claude before an approval, also state in fixed text what will be done, so that text from outsiders can't lead someone to approve the wrong thing

## Moving from an earlier version

These are the main changes when you update from a version dated December 29, 2026 or earlier. Your history keeps working.

| Change                                                                                                       | What to check                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `http` fails on redirects to another origin, and follows at most 5 within the same origin                    | Replace URLs that redirect with their destination ([HTTP redirects](../README.md#http-redirects))                                 |
| If the definition changed between receiving an event and running it, the run fails without starting          | If running the current definition is fine, set `RUN_OTHER_VERSION=true` ([Definition versions](../README.md#definition-versions)) |
| On Cloudflare, a run doesn't start if the mark that it started can't be written to D1                        | Runs fail while D1 is unavailable                                                                                                 |
| On Cloudflare, "Restart" doesn't run a run that has already started                                          | If you used "Restart" to retry, trigger a new event instead                                                                       |
| Waiting for an LLM slot is limited to 300 seconds (counted separately for the per-process and shared limits) | If your runs wait longer, set `LLM_MAX_WAIT_SECONDS`                                                                              |

- Tables in SQLite and D1 are added on first use. Nothing needs changing by hand
- Switching from SQLite to Firestore doesn't move the history or the records ([Sharing state through Firestore](self-hosting.md#sharing-state-through-firestore))
- After going back to an earlier version, the added tables stay but do no harm. Don't go back while runs with `DURABLE_STEPS=true` are waiting
