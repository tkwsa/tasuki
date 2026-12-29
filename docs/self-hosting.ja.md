# 自分のサーバーで動かす

[English](self-hosting.md) | 日本語

「[自分のリポジトリで使う](../README.ja.md#自分のリポジトリで使う)」と「[Slack につなぐ](../README.ja.md#slack-につなぐ)」が済んでいれば、常駐できるサーバーでは `tasuki start` を動かし続けるだけでいい。

- 1 台だけで動かす。2 台にすると、それぞれが自分の記録だけを見るので、定期実行が二重に動く
- 動かし始めたイベントは実行履歴と同じファイル（`RUNS_DB`）に 7 日残し、同じものが届き直しても動かさない。`RUNS_DB=memory` では再起動すると忘れる
- 実行の途中でプロセスが止まっても、`RUNS_DB` が残っていれば、続きからも最初からも動かし直さない（投稿などが重なるため）
- 画面には認証が無いので、外に公開しない

常駐できない環境では HTTP で受け、必要なら部品ごとに分ける。

## HTTP（Events API）で受ける

Socket Mode は Slack と常につながっているので、プロセスを動かし続ける必要がある。リクエストが来たときだけ起動する環境（Cloud Run の最小インスタンス数 0 など）で動かすときは、HTTP で受ける。

1. `.env` に `SLACK_MODE=http` と `SLACK_SIGNING_SECRET`（「Basic Information」の Signing Secret）を書く。`SLACK_APP_TOKEN` は要らない
2. Slack からのリクエストは `SLACK_PORT`（既定 3001）・`SLACK_HOST`（既定 0.0.0.0）の `/slack/events` で受ける。公開 URL をここへ向ける
3. マニフェストの `settings.socket_mode_enabled` を `false` にし、`settings.event_subscriptions.request_url` と各スラッシュコマンドの `url` に `https://<公開 URL>/slack/events` を書いて App を更新する

- リクエストの署名は Bolt が検証する。コマンドとイベントは先に応答（ack）してからワークフローを動かすので、インスタンスが動いている間は Slack の 3 秒の制限に収まる。0 台から起動するときは起動に 3 秒を超えることがあり、スラッシュコマンドは Slack にタイムアウトと表示される（ワークフロー自体は後で動く）
- `SLACK_PORT` は画面の `PORT` と別にする（同じなら起動を止める）。HTTP では受け口を開けなかったら起動を止める。Cloud Run のように `PORT` を基盤が決める環境では、コンテナのポートを `SLACK_PORT` に合わせ、画面の `PORT` は別の値にする
- 既定の `QUEUE=memory` では、応答の後もワークフローは動き続ける。応答を返すと CPU を絞る環境では、リクエストの処理中以外も CPU を割り当てる設定にする（Cloud Run なら「CPU を常に割り当てる」）。そうしないと長いワークフローが途中で止まる。`QUEUE=cloud-tasks` なら Worker がリクエストの中で動かすので要らない
- 停止の合図（SIGTERM）を受けると、実行中のワークフローを 8 秒まで待ってから終わる。それより長いものは途中で切れる
- 画面（`PORT` / `HOST`）は別のポートのままで、認証が無いので公開しない
- 定期実行（`schedule` トリガー）はプロセスの中の時計で動くので、インスタンスが 0 台の間は動かない。定期実行を使うなら最小インスタンス数を 1 にするか、Socket Mode で動かす

## 部品ごとに分けて動かす

この構成は tasuki のリポジトリのソースから動かす（CLI パッケージに、Gateway と Worker を単独で動かす入口は入っていない）。

`pnpm dev` / `pnpm start` は全部を 1 プロセスで動かす。本番では部品ごとに別のサービスにできる。

| 部品    | 入口                          | すること                                                                                                                                 |
| ------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway | `apps/gateway/src/main.ts`    | Slack のイベント・定期実行・Webhook を受け、それぞれを Job（どのワークフローを、どの入力で）にしてキューに積む。ワークフローは動かさない |
| Worker  | `apps/worker/src/main.ts`     | `POST /jobs` で Job を受け、そのとき保存されている定義で動かす                                                                           |
| Studio  | （今は 1 プロセス版の中だけ） | 画面とテスト実行（見るだけの画面は Cloudflare に別の Worker で出せる）                                                                   |

どの受け口も、Job を積み終えてから応答する。`QUEUE=cloud-tasks` で Cloud Tasks を使い、既定の `memory` は同じプロセスの中で動かす。

| 環境変数                      | 使うもの              | 意味                                                                                                                                                        |
| ----------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `QUEUE`                       | Gateway・1 プロセス版 | `memory`（既定）か `cloud-tasks`。Gateway だけで動かすときは `cloud-tasks` にする                                                                           |
| `CLOUD_TASKS_QUEUE`           | Gateway               | `projects/<project>/locations/<location>/queues/<queue>`                                                                                                    |
| `WORKER_URL`                  | Gateway               | Worker の `https://.../jobs`                                                                                                                                |
| `WORKER_TOKEN`                | Gateway・Worker       | 32 文字以上の合言葉。`x-tasuki-token` で送る。Worker はこれが無いと起動しない                                                                               |
| `CLOUD_TASKS_SERVICE_ACCOUNT` | Gateway               | 設定すると、この service account の OIDC トークンをタスクに付ける（Worker 側の Cloud Run の認証を通す）                                                     |
| `EXTERNAL_SCHEDULER`          | Gateway・1 プロセス版 | `true` でプロセスの中の cron を止める（定期実行を Cloud Scheduler から起こすとき）                                                                          |
| `RUN_OTHER_VERSION`           | Worker・1 プロセス版  | `true` で、積んだあとに定義が変わっていても今の定義で動かす。Gateway と Worker を別々にデプロイすると、両方が新しくなるまで版が食い違い、既定では失敗になる |

- Gateway は Cloud Tasks のアクセストークンをメタデータサーバーから取るので、GCP（Cloud Run など）の上で動かす
- Worker はワークフローが失敗しても 200 を返す。失敗は実行の結果で、送り直すと副作用が重なるため。キューの最大試行回数はそれを踏まえて決める。Cloud Tasks は Worker の応答を dispatch deadline（既定 10 分）まで待つので、長い `wait` を使うならそれより長くする
- 同じイベントは 2 か所で止める。Gateway はタスクの名前をイベントから決めるので、Cloud Tasks が同じものを断る。Cloud Tasks が同じタスクを 2 回届けることもあるので、Worker も動かす前に `RUNS_DB` で確かめる。次の場合は止められず、もう一度動く
  - Worker が 2 台以上あり、別の台に届いた（`RUNS_DB` は台ごとに別）
  - Worker が再起動し、記録が消えた（`RUNS_DB=memory` や Cloud Run のファイル。実行の途中で落ちて、Cloud Tasks が送り直したときも同じ）
  - Cloud Tasks がタスクの名前を忘れたあとに同じイベントが届いた（消えたタスクの名前は最長 24 時間、`queue.yaml` で作ったキューでは 9 日残る）
- スラッシュコマンドの失敗は、Worker がコマンドの `response_url` に返す
- Worker は `PORT`（既定 3200）と `HOST`（既定 127.0.0.1）で待ち受ける。Cloud Run では `HOST=0.0.0.0` にする
- Cloud Run は 1 サービスに 1 ポートしか通さない。Slack の HTTP と Webhook は別のポートで待ち受けるので、Cloud Run では Webhook の受け口を別の Gateway のサービスにする（Slack の環境変数なし、`WEBHOOK_PORT` をコンテナのポート、`WEBHOOK_HOST=0.0.0.0`）
- 積んだ実行どうしは互いを待たない。5 分かかるワークフローを毎分の定期実行にすると、5 本が同時に動く
- 定期実行を Cloud Scheduler で起こすなら、Gateway に `EXTERNAL_SCHEDULER=true` を設定し、Cloud Scheduler から Worker に `x-tasuki-token` ヘッダーと `{"workflowId":"daily-report","source":"schedule","trigger":{"channel":"C0123456789"}}` のような本文で `POST /jobs` を送る
- Cloud Scheduler が同じ予定を 2 回送っても、付いてくるヘッダー（`X-CloudScheduler-JobName` と `X-CloudScheduler-ScheduleTime`）で見分けて 1 回だけ動かす。ほかの仕組みから `POST /jobs` を送るなら、本文に `id`（英数字と `-` `_`、100 文字まで）を付けると同じように見分ける。`id` が無ければ届くたびに動く

|          | ローカル                           | 本番（例）                                                                                                                |
| -------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Slack    | Socket Mode                        | HTTP（`SLACK_MODE=http`）                                                                                                 |
| キュー   | 同じプロセスの中（`QUEUE=memory`） | Cloud Tasks                                                                                                               |
| 定期実行 | プロセスの中の croner              | Cloud Scheduler → Worker（`EXTERNAL_SCHEDULER=true`）                                                                     |
| 秘密の値 | `.env`                             | Secret Manager から環境変数で渡す                                                                                         |
| 定義     | `workflows/`                       | イメージに入れた `workflows/`（どのサービスも同じ定義を読む）                                                             |
| 実行履歴 | SQLite のファイル（`RUNS_DB`）     | Worker はそれぞれ自分の SQLite に書くので、別に動かした Worker の実行は画面に出ない。共有の保存先（Cloud SQL など）は今後 |
