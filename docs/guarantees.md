# What each setup guarantees

English | [日本語](guarantees.ja.md)

tasuki can run in three setups, and each guarantees different things. In all of them, **Slack posts and other side effects are not guaranteed to happen exactly once**. When a run is cut off and its outcome is unknown, tasuki doesn't run it again on its own; it records that the outcome is unknown.

## Comparison

|                                  | One process (`tasuki dev` / `tasuki start`)                                         | Split into parts (Cloud Tasks and Firestore)                                                                                                 | Cloudflare                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Guide                            | [Running on your own server](self-hosting.md)                                       | [Running the parts separately](self-hosting.md#running-the-parts-separately)                                                                 | [Running on Cloudflare](cloudflare.md)                                                                |
| Tested with                      | Automated tests                                                                     | Automated tests and a server that imitates the API. **Not tried against the real Firestore**                                                 | Automated tests and a local Workers environment                                                       |
| Queue                            | Inside the process. Jobs that are only queued are lost when it stops                | Cloud Tasks. Queued jobs are kept, and resent if they don't reach a Worker                                                                   | Workflows. Queued jobs are kept as instances                                                          |
| Not running the same event twice | For 7 days, while the `RUNS_DB` file is kept                                        | For 40 days on every instance, with `RUNS_DB` on Firestore. **Without it, each instance only knows its own jobs, so an event can run twice** | For 40 days, using a mark in D1                                                                       |
| Scheduled runs                   | A clock inside the process. Runs due while it is stopped are skipped                | Cloud Scheduler                                                                                                                              | A Cron Trigger every minute                                                                           |
| Run history                      | The latest 1,000 runs in SQLite                                                     | 90 days in Firestore (deletion needs the TTL setting)                                                                                        | The latest 1,000 runs in D1                                                                           |
| When a run is cut off            | Not run again. About 4 minutes after a restart, the history shows it as interrupted | Not run again. Once its 4-minute lease runs out, a running Worker records it in the history                                                  | Not run again. The history records it as failed                                                       |
| Resuming partway                 | No                                                                                  | No                                                                                                                                           | Only with `DURABLE_STEPS=true` (experimental; not for workflows with `loop`, `workflow` or `onError`) |
| Shared LLM limits                | Yes, across processes that use the same `RUNS_DB` file                              | **No** (tasuki won't start if they are set). Only the per-process and per-run limits apply                                                   | Yes, across all runs that use the same D1 database                                                    |

With `RUNS_DB=memory`, both the history and the records that prevent duplicates are lost on restart.

## What "succeeded" means

Success in the queue or the platform doesn't mean the workflow succeeded. When a step fails, tasuki records the result and finishes normally, so that a resend doesn't repeat side effects.

| Where you look                           | When the workflow failed                                         |
| ---------------------------------------- | ---------------------------------------------------------------- |
| Cloud Tasks                              | The task succeeds, because the Worker answers 200                |
| The Workflows dashboard on Cloudflare    | It shows Complete. Errored appears only when the run was cut off |
| The tasuki UI and the `run.finished` log | `failed` with the reason. **Check the outcome here**             |

A `run.interrupted` log means a run was cut off. `onError` doesn't run in that case, so watch for this log separately.

## Running it again after a failure

1. In the history, see which steps finished
2. If the run was interrupted, or its outcome is unknown (`unknown-outcome`), check in Slack or the other service whether the action went through
3. If it didn't, **trigger a new event** (type the command again, post again and so on). Resending the same delivery doesn't run it, and neither does "Redeliver" on GitHub or "Restart" on Cloudflare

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

## Not possible yet: waiting for approval

"Have an agent investigate, wait for the result, and continue once a person approves" can't be a single workflow today, because no step waits for an outside reply. What follows is a design example, not a runnable sample.

- The first workflow posts its findings and the command that continues the work, then ends
- Someone reads the findings and types that command, which starts the second workflow
- The two runs have different IDs and nothing links them. The second can't read the first one's output
- Anyone in the workspace can type the command. To limit who can approve, start the second workflow with a `filter` on `{{ trigger.user }}`

## Moving from an earlier version

Definitions and history keep working. Only these behaviors change.

| Change                                                                                                 | What to check                                                                                     |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `http` fails on redirects to another origin                                                            | Replace URLs that redirect with their destination ([HTTP redirects](../README.md#http-redirects)) |
| On Cloudflare, a run doesn't start if its mark can't be written to D1. "Restart" doesn't run it either | If you used "Restart" to retry, trigger a new event instead                                       |
| Waiting for an LLM slot is limited to 300 seconds                                                      | If your runs wait longer, set `LLM_MAX_WAIT_SECONDS`                                              |

- Tables in SQLite and D1 are added on first use. Nothing needs changing by hand
- Switching from SQLite to Firestore doesn't move the history or the records ([Sharing state through Firestore](self-hosting.md#sharing-state-through-firestore))
- After going back to an earlier version, the added tables stay but do no harm. Don't go back while runs with `DURABLE_STEPS=true` are waiting
