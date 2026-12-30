# 自分のサーバーで動かす

[English](self-hosting.md) | 日本語

「[自分のリポジトリで使う](../README.ja.md#自分のリポジトリで使う)」と「[Slack につなぐ](../README.ja.md#slack-につなぐ)」が済んでいれば、常駐できるサーバーでは `tasuki start` を動かし続けるだけでいい。

- 1 台だけで動かす。2 台にすると、それぞれが自分の記録だけを見るので、定期実行が二重に動く（[Firestore で共有](#firestore-で共有する)していれば 1 回だけ動く）
- 動かし始めたイベントは実行履歴と同じファイル（`RUNS_DB`）に 7 日残し、同じものが届き直しても動かさない。`RUNS_DB=memory` では再起動すると忘れる
- 実行の途中でプロセスが止まっても、`RUNS_DB` が残っていれば、続きからも最初からも動かし直さない（投稿などが重なるため）。起動し直して 4 分ほどたつと「途中で切れた」と履歴に出るので、どこまで済んだかを確かめて、必要なら起動し直す
- 画面には認証が無いので、外に公開しない

常駐できない環境では HTTP で受け、必要なら部品ごとに分ける。

## HTTP（Events API）で受ける

Socket Mode は Slack と常につながっているので、プロセスを動かし続ける必要がある。リクエストが来たときだけ起動する環境（Cloud Run の最小インスタンス数 0 など）で動かすときは、HTTP で受ける。

1. `.env` に `SLACK_MODE=http` と `SLACK_SIGNING_SECRET`（「Basic Information」の Signing Secret）を書く。`SLACK_APP_TOKEN` は要らない
2. Slack からのリクエストは `SLACK_PORT`（既定 3001）・`SLACK_HOST`（既定 0.0.0.0）の `/slack/events` で受ける。公開 URL をここへ向ける
3. マニフェストの `settings.socket_mode_enabled` を `false` にし、`settings.event_subscriptions.request_url`・`settings.interactivity.request_url`（`approval` のボタンを受ける）と各スラッシュコマンドの `url` に `https://<公開 URL>/slack/events` を書いて App を更新する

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
| Worker  | `apps/worker/src/main.ts`     | `POST /jobs` で Job を受け、そのとき保存されている定義で動かす（積んだときと版が違えば、動かさず失敗にする）                             |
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
- 同じイベントは 2 か所で止める。Gateway はタスクの名前をイベントから決めるので、Cloud Tasks が同じものを断る。Cloud Tasks が同じタスクを 2 回届けることもあるので、Worker も動かす前に `RUNS_DB` で確かめる。Worker の側を台どうしや再起動の前後でも効かせるには、[Firestore で共有する](#firestore-で共有する)。共有していないと、次の場合は止められず、もう一度動く
  - Worker が 2 台以上あり、別の台に届いた（`RUNS_DB` が台ごとに別）
  - Worker が再起動し、記録が消えた（`RUNS_DB=memory` や Cloud Run のファイル。実行の途中で落ちて、Cloud Tasks が送り直したときも同じ）
  - Cloud Tasks がタスクの名前を忘れたあとに同じイベントが届いた（消えたタスクの名前は最長 24 時間、`queue.yaml` で作ったキューでは 9 日残る）
- スラッシュコマンドの失敗は、Worker がコマンドの `response_url` に返す
- Worker は `PORT`（既定 3200）と `HOST`（既定 127.0.0.1）で待ち受ける。Cloud Run では `HOST=0.0.0.0` にする
- Cloud Run は 1 サービスに 1 ポートしか通さない。Slack の HTTP と Webhook は別のポートで待ち受けるので、Cloud Run では Webhook の受け口を別の Gateway のサービスにする（Slack の環境変数なし、`WEBHOOK_PORT` をコンテナのポート、`WEBHOOK_HOST=0.0.0.0`）
- 積んだ実行どうしは互いを待たない。5 分かかるワークフローを毎分の定期実行にすると、5 本が同時に動く
- 定期実行を Cloud Scheduler で起こすなら、Gateway に `EXTERNAL_SCHEDULER=true` を設定し、Cloud Scheduler から Worker に `x-tasuki-token` ヘッダーと `{"workflowId":"daily-report","source":"schedule","trigger":{"channel":"C0123456789"}}` のような本文で `POST /jobs` を送る
- Cloud Scheduler が同じ予定を 2 回送っても、付いてくるヘッダー（`X-CloudScheduler-JobName` と `X-CloudScheduler-ScheduleTime`）で見分けて 1 回だけ動かす。ほかの仕組みから `POST /jobs` を送るなら、本文に `id`（英数字と `-` `_`、100 文字まで）を付けると同じように見分ける。`id` が無ければ届くたびに動く

|                       | ローカル                           | 本番（例）                                                                                          |
| --------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| Slack                 | Socket Mode                        | HTTP（`SLACK_MODE=http`）                                                                           |
| キュー                | 同じプロセスの中（`QUEUE=memory`） | Cloud Tasks                                                                                         |
| 定期実行              | プロセスの中の croner              | Cloud Scheduler → Worker（`EXTERNAL_SCHEDULER=true`）                                               |
| 秘密の値              | `.env`                             | Secret Manager から環境変数で渡す                                                                   |
| 定義                  | `workflows/`                       | イメージに入れた `workflows/`（どのサービスも同じ定義を読む）                                       |
| 実行履歴と Job の状態 | SQLite のファイル（`RUNS_DB`）     | [Firestore](#firestore-で共有する)（`RUNS_DB=firestore://...`）。どの Worker の実行も同じ一覧に出る |

## Firestore で共有する

Worker を何台も動かすときと Cloud Run では、`RUNS_DB` を Firestore に向ける。Job の状態と実行履歴の両方が、どの Worker からも同じものになる。

```bash
RUNS_DB="firestore://projects/<project>/databases/(default)"
```

1. Firestore のデータベースを Native モードで作る

   ```bash
   gcloud firestore databases create --location=<location>
   ```
2. Worker（と画面）の service account に `roles/datastore.user` を付ける。トークンはメタデータサーバーから取るので、GCP の上で動かす
3. 画面でワークフローごとの履歴を出すための索引を作る。無いと、その一覧だけが読めない

   ```bash
   gcloud firestore indexes composite create --collection-group=tasuki_runs \
     --field-config=field-path=workflowId,order=ascending \
     --field-config=field-path=savedAt,order=descending
   ```
4. 古い記録を消す設定を入れる。無いと、たまり続ける

   ```bash
   gcloud firestore fields ttls update expireAt --collection-group=tasuki_jobs --enable-ttl
   gcloud firestore fields ttls update expireAt --collection-group=tasuki_runs --enable-ttl
   ```

今までの SQLite の履歴は移らない。`RUNS_DB` を元に戻せば前の履歴に戻る。どちらも相手の側で動かした Job は知らないので、切り替えの前後に同じイベントが届き直すと、もう一度動く。

**画面で見る**: 1 プロセス版を、同じ `RUNS_DB` で、Slack のトークンを渡さずに `EXTERNAL_SCHEDULER=true` と `UI_READ_ONLY=true` で動かす。受け口は動かず、全部の Worker の履歴が見える。トークンをメタデータサーバーから取るので GCP の上（Compute Engine の VM など）で動かし、認証が無いので外には出さず、SSH のポート転送で見る。

**保証すること・しないこと**

- 同じ Job を取れるのは 1 つの Worker だけで、終わった Job は再起動しても動かし直さない。覚えているのは 40 日、履歴は 90 日（手順 4 を入れたとき。実際に消えるのは、過ぎてから 24 時間以内がふつう）。40 日を過ぎて届いた同じ Job は、もう一度動く
- 動かしているあいだ、Worker は 1 分ごとに期限（4 分）を延ばす。延ばされずに過ぎた Job は「途中で切れた」として履歴とログ（`run.interrupted`）に残す。見つけるのは、動いている Worker か画面のプロセスが 1 分ごとにする。0 台のあいだと、Cloud Run の既定（リクエストの処理中だけ CPU を割り当てる）で待っているあいだは見つからず、次のリクエストか起動のときに出る
- 途中で切れた Job は、どこまで動いたか（Slack への投稿が済んだかなど）が分からないので、自動では動かし直さない。確かめてから、イベントを起こし直す
- 外のサービスへの投稿などが、ちょうど 1 回になることまでは保証できない
- Firestore に届かないときは、動かさずに 500 を返し、Cloud Tasks の送り直しに任せる。キューの最大試行回数は 2 回以上にしておく。`QUEUE=memory` では送り直されないので、そのイベントは失われる（`job.claim_failed` のログに残る）
- Firestore に書けたのに応答だけが届かず、やり直しも失敗したときは、1 ステップも動いていないのに「途中で切れた」と残ることがある。送り直されても動かないので、起こし直す

**費用のめやす**: 1 回の実行で、書き込みが 3 回（始まり・終わり・履歴）と読み取りが 1 回。1 分を超える実行は、1 分ごとに読み書きが 1 回ずつ増える。ほかに、動いているプロセスごとに 1 分 1 回の読み取り、画面の一覧を開くたびに最大 50 回の読み取り、期限切れの削除がかかる。無料枠は 1 日あたり読み取り 5 万回・書き込み 2 万回（TTL の削除は対象外）。最新の料金は [Firestore の料金](https://firebase.google.com/docs/firestore/pricing)で確かめる。

本物の Firestore ではまだ確かめていない（REST API を真似たサーバーで確かめている）。`FIRESTORE_EMULATOR_HOST` を設定すると、エミュレータに送る。
