# tasuki

[![CI](https://github.com/tkwsa/tasuki/actions/workflows/ci.yml/badge.svg)](https://github.com/tkwsa/tasuki/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Demo](https://img.shields.io/badge/demo-tasuki.tkwsa.dev-orange)](https://tasuki.tkwsa.dev/demo/)

[English](README.md) | 日本語

駅伝の襷のように、ステップが前の結果を次へ渡していく Slack のワークフロー。

Slack App（[Bolt for JavaScript](https://docs.slack.dev/tools/bolt-js/)）で動くワークフローを YAML で定義し、ブラウザで閲覧・編集・テスト実行できるようにした手元用の試作。

- ワークフローは `workflows/*.yaml` に 1 ファイル 1 本で置く。画面で保存すると、このファイルが書き換わる
- Slack とは既定では Socket Mode でつなぐので、公開 URL は要らない（HTTP の Events API でも受けられる）
- Slack のトークンが無くても、画面とテスト実行は動く

## 動かし方

Node.js 24 以上と pnpm が要る。

```sh
pnpm install
cp .env.example .env   # Slack につなぐときだけトークンを書く
pnpm dev               # http://127.0.0.1:3000
```

### 自分のリポジトリから使う

1 つの CLI パッケージにまとめられるので、使う側のリポジトリには定義と設定だけを置ける。レジストリにはまだ公開していないので、ここで tgz を作り、そのファイルを入れる。

```sh
pnpm pack:cli                       # apps/cli/tasuki-<version>.tgz に書き出す

cd ../my-workflows
pnpm add ../tasuki/apps/cli/tasuki-0.1.0.tgz
```

使う側の `package.json` の `scripts` にコマンドを足す。

```json
{ "scripts": { "dev": "tasuki dev", "start": "tasuki start" } }
```

- どちらも、実行したフォルダの `workflows/` と `.env` を使う。環境変数は `.env.example` と同じ
- `tasuki dev` は `workflows/` を見張り、ファイルを直接書き換えたときも定期実行を登録し直す。`tasuki start` では、直接書き換えたら再起動する（画面での保存はどちらでも反映される）
- 使う側のリポジトリをほかの人や CI でも入れるなら、tgz をその中に置いてコミットする（リポジトリの外のパスは相手の環境に無い）
- 実行履歴は `.tasuki/` に残る。`.env` と一緒に `.gitignore` に足す

### Slack につなぐ

1. [Slack API](https://api.slack.com/apps) で「Create New App」→「From an app manifest」を選び、`slack-app-manifest.yaml` を貼り付ける
2. 「Basic Information」→「App-Level Tokens」で `connections:write` のトークン（`xapp-`）を作り、`SLACK_APP_TOKEN` に書く
3. ワークスペースにインストールし、「OAuth & Permissions」の Bot User OAuth Token（`xoxb-`）を `SLACK_BOT_TOKEN` に書く
4. 使うチャンネルに App を招待する

スラッシュコマンドは Slack 側にも登録が要る。ワークフローでコマンドを増やしたら、マニフェストにも足して App を更新する。

応答が遅れて Slack が同じイベントを送り直したとき（理由が `http_timeout`）は、二重に動かさないよう捨てる。接続エラーなどで最初の配信が届かなかった送り直しは動かす。Socket Mode と HTTP のどちらでも同じ。

### HTTP（Events API）で受ける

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

### Cloudflare Workers で動かす

使う側のリポジトリから、Slack の受け口・定期実行・Webhook を Cloudflare にデプロイできる（「自分のリポジトリから使う」の続き）。画面は別の Worker で載せる（次の節）。

| 役割                    | 使うもの                                      |
| ----------------------- | --------------------------------------------- |
| Slack・Webhook を受ける | Worker（`/slack/events`、`/webhooks/<id>`）   |
| ワークフローを動かす    | Workflows（失敗しても自動では動かし直さない） |
| 定期実行                | 毎分の Cron Trigger                           |
| 実行履歴                | D1（テーブルは最初に使うときに作る）          |
| 定義                    | デプロイのときに `workflows/` を同梱          |

1. `pnpm-workspace.yaml` に下を書いてから `pnpm add -D wrangler` で足し（書かないと、未承認のビルドスクリプトがあるとして pnpm が止まる）、[`apps/cloudflare/wrangler.example.jsonc`](apps/cloudflare/wrangler.example.jsonc) を `wrangler.jsonc` として置く

   ```yaml
   allowBuilds:
     esbuild: false
     workerd: false
     sharp: false
   ```

2. `package.json` の `scripts` に足す

   ```json
   { "scripts": { "dev:cf": "wrangler dev", "deploy": "wrangler deploy", "secret": "wrangler secret put" } }
   ```

3. `pnpm run deploy` でデプロイする。先に `tasuki build-cloudflare` が動き、読めない定義があれば止まる。push で自動でデプロイするなら「GitHub とつないでデプロイする」
4. `pnpm secret SLACK_SIGNING_SECRET` と `pnpm secret SLACK_BOT_TOKEN` で値を入れる。`llm` ステップを使うなら `ANTHROPIC_API_KEY`、ワークフローから引く `WF_*` も同じように入れる
5. Slack App を HTTP に切り替える（「HTTP（Events API）で受ける」の 3）。URL は `https://<Worker の URL>/slack/events`

- 手元で試すときは、secret を `.dev.vars` に書いて `pnpm dev:cf`。`.dev.vars` と `.wrangler/` は `.gitignore` に足す
- 定義を変えたらデプロイし直す
- 定期実行には `timezone` を書く（Workers の時刻は UTC なので、無ければデプロイを止める）。cron に秒は書けない（毎分しか起きないため）
- 1 回の実行は 6 時間まで。途中で切れたら、履歴に失敗として残る（`onError` は動かない）
- ほかの bot の投稿での起動の上限（1 分 5 回）は、Cloudflare の拠点ごとに数えるおおよその値になる
- `LLM_MAX_CONCURRENCY` は 1 回の実行の中だけで効く（実行ごとに別々に動くため）
- 結果が大きすぎて D1 の 1 行（2 MB）に収まらない実行は、入力と出力を落として成否だけを残す
- 無料プランは 1 回の CPU 時間が 10 ms まで、外への通信は 1 回の起動で 50 件までなので、足りずに失敗するなら有料プランにする

### Cloudflare で画面を見る

定義と実行履歴を見るだけの画面を、受け口とは別の Worker で載せられる。編集とテスト実行はできない。[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) でログインした人だけが開ける。Access の設定が外れても中身が見えないよう、Worker でも Access の JWT を確かめる。

1. [`apps/cloudflare/wrangler.studio.example.jsonc`](apps/cloudflare/wrangler.studio.example.jsonc) を `wrangler.studio.jsonc` として置き、`database_id` に受け口の Worker が使っている D1 の ID を書く（Cloudflare の画面の D1 で見る）
2. `package.json` の `scripts` に `"deploy:studio": "wrangler deploy -c wrangler.studio.jsonc"` を足し、`pnpm run deploy:studio` でデプロイする。この時点では 503 を返す
3. Cloudflare の画面でこの Worker の「Access」→「Protect this Worker behind Access」を開き、「All traffic」を選んで、見てよい人だけを許可する
4. `wrangler.studio.jsonc` の `ACCESS_TEAM_DOMAIN`（`https://<チーム名>.cloudflareaccess.com`）と `ACCESS_AUD`（Zero Trust の「Access controls」→「Applications」→ このアプリの「Edit」→「Additional settings」にある Application Audience (AUD) Tag）を書き、デプロイし直す

- 定義はこちらにも同梱するので、変えたら両方をデプロイし直す
- 503 なら `ACCESS_TEAM_DOMAIN` か `ACCESS_AUD` が無いか読めない、またはチーム名の違いや一時的な障害で Access の鍵を取れない（理由は Worker のログに出る）。ログインしたのに 403 なら、値が違うか、Access がこの URL を守っていない

### GitHub とつないでデプロイする

Cloudflare の Workers Builds で使う側のリポジトリをつなぐと、main に push するたびにデプロイされ、手元での `wrangler login` は要らない。設定ファイルと `scripts` は上の 2 つの節と同じものを使う。

1. tasuki の tgz をリポジトリの中（`vendor/` など）に置き、`package.json` からそのパスで参照して、lockfile と一緒にコミットする
2. GitHub に push してから、Cloudflare の「Workers & Pages」→「Create application」→「GitHub」でリポジトリを選ぶ
3. Worker ごとに 1 回ずつ、下の値でつなぐ。Worker の名前は設定ファイルの `name` と揃え、Build command は空のままにする

   | Worker         | Deploy command           | Preview command                    |
   | -------------- | ------------------------ | ---------------------------------- |
   | Slack の受け口 | `pnpm run deploy`        | `pnpm run deploy --dry-run`        |
   | 画面           | `pnpm run deploy:studio` | `pnpm run deploy:studio --dry-run` |

4. `SLACK_SIGNING_SECRET` などは、Worker の「Settings」→「Variables and Secrets」に種類「Secret」で足し、デプロイする

- D1 は受け口の最初のデプロイで作られる。画面の `database_id` は、その後で書く
- tgz を新しくするときは、ファイル名も変える（同じ名前のままだと、中身が変わったことが分かりにくい）

うまくいかないとき:

- `Fetching repository failed` でビルドが止まる: リポジトリが空でないか、GitHub 側で Cloudflare にこのリポジトリへのアクセスを許可しているかを見る
- Slack の Request URL が Verified にならない: `/slack/events` に署名なしで POST し、503 なら secret が Worker に届いていない、401 なら届いている（401 でも Verified にならないなら Signing Secret の値が違う）
- 入れたはずの secret が届かない: ビルド用の変数の欄に入れていないか、種類が「Text」になっていないかを見る。前者は動いている Worker に渡らず、後者は次のデプロイで消える

### Webhook（GitHub）で受ける

`webhook` トリガーのワークフローは、外のサービスからの配信で動く。今は GitHub だけ。

```yaml
trigger:
  type: webhook
  provider: github
  events: [push, issues.opened] # 省略すると全部のイベントで動く
  secretEnv: WF_GITHUB_SECRET # Webhook の secret を入れた環境変数
```

1. `WEBHOOK_PORT`（と `WEBHOOK_HOST`、既定は 127.0.0.1）を設定すると受け口が開く。配信先は `/webhooks/<ワークフローの id>`
2. GitHub のリポジトリの設定で、その URL・content type `application/json`・`WF_GITHUB_SECRET` と同じ secret で Webhook を足す

- `X-Hub-Signature-256` が合わない配信は 401 で断る。secret の環境変数が無いワークフローは動かさない（503）
- `ping` と `events` に無いイベントは、何も動かさずに 202 を返す。`events` にはイベント名（`issues`）か、イベントと action（`issues.opened`）を書く
- 512 KB を超える本文は断る（payload を Job に載せて積むので、Cloud Tasks のタスクの上限 1 MB に収める）。`WEBHOOK_PORT` は画面の `PORT` とも `SLACK_PORT` とも別にする
- secret は `WF_` の環境変数に置くので、どのワークフローのテンプレートからも `{{ env.WF_... }}` で読める。ワークフローを書くのは信頼できる人だけにする
- `X-GitHub-Delivery` で重複を落とさないので、手で再配信するともう一度動く

### 紹介ページとデモ

`apps/site/pages/` に紹介ページ（英語）を、`apps/site/src/demo/` にブラウザだけで動くデモを置いている。デモは `apps/site/src/demo/workflows/*.yaml`（英語のサンプル）を埋め込み、画面とエンジンをそのままブラウザで英語表示で動かす（エンジンのエラー文は日本語のまま）。Slack への投稿・HTTP・LLM は作り物の返答にし、外には出ない。編集はメモリにだけ残り、再読み込みで元に戻る。

```sh
pnpm build:site   # site-dist/ に書き出す
pnpm dev:site     # 書き出して http://127.0.0.1:8000 で配る（デモは /demo/）
```

Cloudflare Pages に置くときは、ビルドコマンドを `pnpm build:site`、出力先を `site-dist` にする。デモの中の画面は `/demo/#/workflows/hello` のように URL のハッシュで表すので、配信側の書き換え設定は要らない。

## ワークフローの書き方

```yaml
id: github-status # ファイル名（github-status.yaml）と同じにする
name: GitHub の稼働状況
description: 任意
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

### トリガー

| type       | 項目                                                 | 起動するとき                                              | テンプレートで使える値                                                                       |
| ---------- | ---------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `command`  | `command`                                            | スラッシュコマンド                                        | `trigger.user` `trigger.channel` `trigger.command` `trigger.text`                            |
| `message`  | `pattern`（正規表現） `bots`（既定 false）           | 本文が pattern に当たるメッセージ                         | `trigger.user` `trigger.channel` `trigger.text` `trigger.ts`（bot の投稿なら `trigger.bot`） |
| `mention`  | `pattern`（省略可） `bots`（既定 false）             | App へのメンション（本文は先頭のメンションを外したもの）  | 同上                                                                                         |
| `schedule` | `cron` `channel` `timezone`（省略可）                | cron の時刻                                               | `trigger.channel` `trigger.firedAt`                                                          |
| `webhook`  | `provider`（`github`）`secretEnv` `events`（省略可） | 署名の合う配信が `/webhooks/<ワークフローの id>` に届いた | `trigger.provider` `trigger.event` `trigger.action` `trigger.delivery` `trigger.payload`     |

### ステップ

ステップは上から順に動く。途中で失敗したら、残りは実行しない。

| type         | n8n でいうと                                 | 項目                                                                                                                                   | 出力                                                                                             |
| ------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `template`   |                                              | `text`                                                                                                                                 | `{ text }`                                                                                       |
| `http`       | HTTP Request                                 | `url` `method`（既定 GET） `headers` `body` `sendInTest`（既定 false）                                                                 | `{ status, ok, body }`。JSON なら body はオブジェクト。4xx/5xx は失敗                            |
| `slack.post` | Slack                                        | `text` `channel`（既定はトリガーのチャンネル） `thread`（true でトリガーのスレッドに返信）                                             | `{ channel, ts }`                                                                                |
| `set`        | Edit Fields (Set)                            | `values`（中の文字列をテンプレートとして描画したもの）                                                                                 | `values` を描画したもの                                                                          |
| `filter`     | Filter                                       | `condition`                                                                                                                            | `{ passed }`。偽なら残りのステップを飛ばして終える（失敗ではない）                               |
| `loop`       | Loop Over Items                              | `items`（配列になるテンプレート） `steps`（要素ごとに動かすステップ）                                                                  | 要素ごとの `{ <中のステップ id>: 出力 }` の配列                                                  |
| `wait`       | Wait                                         | `seconds`（3600 まで）                                                                                                                 | `{ waitedSeconds }`                                                                              |
| `llm`        | AI（Anthropic）                              | `prompt` `system` `model`（既定 claude-opus-5-5） `maxTokens`（既定 4096） `effort` `timeoutSeconds`（既定 60） `maxRetries`（既定 1） | `{ text, model, stopReason, usage }`                                                             |
| `fail`       | Stop and Error                               | `message`                                                                                                                              | なし。`message` を描画した文で実行を失敗にし、残りを飛ばす                                       |
| `list`       | Sort / Limit / Remove Duplicates / Split Out | `items`（配列になるテンプレート） `unique` `sort` `limit` `pluck`（どれか 1 つ以上）                                                   | 加工した配列                                                                                     |
| `workflow`   | Execute Workflow                             | `workflow`（呼ぶワークフローの id） `input`（呼んだ先の `trigger` になる値）                                                           | 呼んだ先の `{ <ステップ id>: 出力 }`。呼んだ先が失敗したら失敗                                   |
| `datetime`   | Date & Time                                  | `value`（ISO 8601 か UNIX 秒。省略すると今） `add`（`days` `hours` `minutes` `seconds`） `timezone`（既定 UTC）                        | `{ iso, unix, timezone, date, time, datetime, year, month, day, hour, minute, second, weekday }` |

`steps` のどれかが失敗したときだけ動かすステップを `onError` に書ける（n8n の Error Workflow に当たる）。`steps` の出力に加えて、`{{ error.stepId }}`（失敗したステップ）と `{{ error.message }}`（理由）を引ける。

```yaml
onError:
  - id: report-failure
    type: slack.post
    channel: C0123ALERT
    text: "{{ error.stepId }} で失敗した: {{ error.message }}"
```

- `onError` が失敗しても、実行の結果は元の失敗のまま（`onError` の結果は実行結果の画面に別の表で出る）
- ステップ id は `steps` と `onError` で重ならないようにする
- `workflow` ステップで呼んだ先の `onError` は動かさない。呼んだ先の失敗は呼んだ側の失敗になるので、呼んだ側の `onError` で拾う
- ステップ数の上限（1000 個）で止まったときも知らせられるよう、`onError` の分は数え直す。`llm` の回数は数え直さず、`steps` と合わせて数える（`llm` の上限で失敗した実行では、`onError` の中の `llm` も失敗する）
- スラッシュコマンドから動かして失敗したとき、`onError` がすべて成功していれば、本人だけに見える失敗の返信はしない（`onError` が失敗したら返す）

どのステップにも `if` で条件を書ける。偽ならそのステップだけ飛ばし、後続は続ける（n8n の IF に当たる）。

```yaml
- id: notify
  type: slack.post
  text: 失敗が {{ steps.fetch.body.failed }} 件ある
  if:
    value: "{{ steps.fetch.body.failed }}"
    gt: 0
```

条件（`if` と `filter` の `condition`）は、`value` をテンプレートとして描画した文字列を 1 つの比べ方で比べる。

| 比べ方                | 真になるとき                                                      |
| --------------------- | ----------------------------------------------------------------- |
| `equals` `notEquals`  | 文字列が同じ / 違う（比べる側もテンプレートが使える）             |
| `contains`            | 文字列を含む                                                      |
| `matches`             | 正規表現に当たる                                                  |
| `gt` `gte` `lt` `lte` | 数値として大きい / 以上 / 小さい / 以下（数値にならなければ失敗） |
| `exists`              | `true` なら空でない、`false` なら空（値が無い・null も空）        |

複数の条件は `all:`（すべて）か `any:`（どれか）の下に並べる。

- `set` と `loop` の `items` では、`"{{ steps.fetch.body.items }}"` のように `{{ }}` 1 つだけの文字列は、文字列にせず配列やオブジェクト、数値のまま取り出す
- `loop` の中のステップでは `item`（今の要素）と `index`（0 始まり）が使え、外のステップの出力も引ける。中で `filter` が偽になった要素は、その要素だけ止めて出力から外す。入れ子の `loop` は書けない。1 回に回せるのは 100 件まで
- ステップ id は `loop` の中も含めて、ワークフロー全体で重ならないようにする
- `list` は重複を除く（`unique`）→ 並べ替える（`sort`）→ 件数を絞る（`limit`）→ 値を取り出す（`pluck`）の順に当てる。`unique` は `true` なら要素そのもの、パス（`user.id` など）ならその値で比べ、先に出たものを残す。`unique` のパスの値が無い要素は、どれも同じ「値なし」として 1 件だけ残る。`sort` は `by`（省くと要素そのもの）と `order`（`asc` / `desc`、既定 `asc`）で、数値は大小、それ以外は文字列で比べ、数値は文字列より前に並べる。値の無い要素はどちらの順でも後ろに回す。1 回に扱えるのは 10000 件まで
- `workflow` で呼べるのは、保存済みで定義が正しいワークフローだけ。呼んだ先のトリガーは使わず、`input` を `trigger` として上から順に動かす（`slack.post` の投稿先を省くなら `input` に `channel` を渡す）。テスト実行では呼んだ先も dry-run になる。自分を含む循環する呼び出しは失敗にし、深さは 5 段まで。`llm` の回数の上限は呼んだ先も合わせて数える
- 1 回の実行で動かせるステップは、`loop` の中と `workflow` で呼んだ先も合わせて 1000 個まで（`if` で飛ばしたものは数えない）。`loop` の中で `workflow` を呼ぶと回数が掛け算で増えるので、超えたらそのステップを失敗にする。`onError` は `steps` とは別に数える
- `datetime` の `add` は経過時間を足すので、夏時間の切り替えをまたぐと暦の上では 1 時間ずれる。`value` は時差付きの ISO 8601（`2026-12-16T09:00:00+09:00`、`Z` も可）か UNIX 秒（数字だけ。Slack の `ts` の形も読める）。時差の無い日時はサーバーの時刻で読まれてずれるので失敗にする。前の `datetime` の結果を渡すときは `iso` を使う
- `wait` や `llm` で長くかかるワークフローをスラッシュコマンドから動かすと、失敗の通知が届かないことがある（コマンドへの返信に使う URL は 30 分で切れる）。長い待機は定期実行かメッセージのトリガーで使う
- `llm` の prompt に `{{ env.* }}` を入れない。返答の中で形を変えられると伏せ字にならず、Slack にも実行結果にも残る
- `llm` は Claude API を呼ぶ。認証は `ant auth login`（ブラウザでサインイン）か、環境変数 `ANTHROPIC_API_KEY`。安全上の理由で断られたときは、API 側の既定のフォールバック先のモデルで続ける。それでも断られたら失敗にする
- `llm` の返答が `maxTokens` で切れたら失敗にする（途中で切れた文を投稿しない）。`timeoutSeconds` は 1 回の試行ごとの上限で、再試行するとおよそ (`maxRetries` + 1) 倍に、再試行の前の待ち（レート制限なら API が指定する秒数）を足した時間がかかる。その間は下の同時実行の枠を 1 つ使い続ける。文脈長の上限で切れたときも失敗にする
- `llm` の呼び出しには上限がある。同時に走るのはプロセス全体で `LLM_MAX_CONCURRENCY` 件（既定 4）までで、超えた分は順番を待つ（待ち時間に上限は無く、`timeoutSeconds` にも含まれない）。1 回の実行で呼べるのは `loop` の中も含めて `LLM_MAX_CALLS_PER_RUN` 回（既定 20）までで、超えたらそのステップを失敗にする。回数はステップ単位で数え、SDK の再試行は数えないので、課金されるリクエストは最大でこの (`maxRetries` + 1) 倍になる。どちらも環境変数で変えられる

文字列の中の `{{ path }}` は、`trigger.*` `steps.<ステップ id>.*` `env.*` の値で置き換わる。

- Slack の入力を URL や JSON に埋め込むときは、フィルタでエスケープする。`{{ trigger.text | url }}` は URL 用、`{{ trigger.text | json }}` は JSON の値（引用符付き）になる。そのまま埋め込むと、入力でクエリや JSON を書き換えられる
- API トークンなどは YAML に書かず、`WF_` で始まる環境変数に置いて `{{ env.WF_API_TOKEN }}` で引く。`WF_` 以外（Slack のトークンなど）は引けない。4 文字以上の値は、実行結果の画面とログで `***` になる
- 編集・削除やスレッドからのチャンネル同時投稿など、subtype 付きのメッセージでは起動しない（Webhook などからの bot の投稿 `bot_message` は除く）
- bot の投稿（監視ツールのアラートなど）では、既定では起動しない。`message` / `mention` トリガーに `bots: true` を書くと起動し、`trigger.bot` に投稿元の bot id が入る。tasuki 自身の投稿では、無限ループを防ぐため `bots` に関わらず起動しない。ただし `bots: true` のワークフローが Webhook や別の bot を経由して同じチャンネルに投稿すると、自分の投稿としては捨てられずにループしうる。そのため bot の投稿での起動は、ワークフローとチャンネルの組ごとに 1 分 5 回までにしている（超えた分は起動せずログに残す）
- bot の投稿では、`message` の pattern を本文に添付（attachments）の pretext / title / text（無ければ fallback）をつなげた文に当てる。アラートは本文が空で添付にだけ中身があることが多いため。`trigger.text` もこの文になる。人の投稿と `mention` は今までどおり本文だけ

## 画面

画面（Studio）はペインに分かれていて、大きさを変えたり折りたたんだりできる。

- 左: ワークフローの一覧と定期実行の次回時刻。何も開いていないときは、中央に直近の実行を並べる
- 中央: YAML のエディタ。定義のエラーは該当する行に印を付け、エディタの下にも並べる（`UI_READ_ONLY=true` のときは閲覧だけ）
- 右: トリガーからステップまでを上から並べたグラフ。`loop` は中のステップを持つ枠、`onError` は別の列で描く。YAML を打つとすぐ変わり、エラーのあいだは最後に正しかったときのグラフを出す。ノードを押すと YAML の該当する行に飛ぶ。テスト実行のあとはノードごとに状態を出す
- グラフからの編集: 線の ＋ でその位置に、列の最後の枠でその列（`loop` の中や `onError` も）の最後にステップを足す。ドラッグで同じ列の中を並べ替える。ステップを押すと、右端に種類・項目・`if` のフォームが出て、並べ替え・複製・削除もできる。テンプレートを書く項目では、そのステップから引ける値（トリガーの入力・前のステップの出力・`loop` の `item` など）を選んで `{{ }}` として入れられる。どの操作も YAML を書き換えるだけで、触っていない所のコメントや書式は残る。エディタの undo（とバーの ↶ ↷）で戻せる。YAML が読めないあいだはグラフから編集できない
- 見せ方: バーで「グラフ」（グラフとフォーム）・「分割」（全部）・「YAML」（エディタだけ）を切り替える
- 下: テスト用のトリガー入力、テスト結果、そのワークフローの直近の実行
- テスト実行: 保存前の定義（`UI_READ_ONLY=true` のときは保存されている定義）と、任意のトリガー入力（JSON）で動かす。`slack.post` は投稿せずに投稿内容だけを表示する。`wait` は待たない。`http` は GET だけ実際に送り、POST などは送らずに `{ status: null, ok: true, body: null, dryRun: true }` を返す（書き込みや通知を試しに動かさないため。テスト実行でも送りたいステップには `sendInTest: true` を書く。送らなかった http の出力は中身が空なので、それを `if` / `filter` / `loop` やほかの URL で読む後ろのステップは、本番と違う結果になりうる。GET でも書き込みや通知になる API はあるので、そういう URL はテスト実行で試さない）。`llm` は実際にリクエストする（課金される）
- 実行結果: ステップごとの状態・時間・入出力。`loop` は要素ごとの結果も見られる
- テストとデバッグ: グラフでステップを選ぶと、右端のフォームに「このステップだけ試す」（前のステップは最後の実行の出力を使い、そのステップまで動かす）と「ここまで実行」がある。「固定した出力」に JSON を書くか「最後の実行の出力を固定」を押すと、テスト実行でそのステップは動かさずにその値を出力にする（外部 API の結果を手で書けばモックになる。LLM の結果を固定して後ろのステップだけ直せる）。固定した出力はブラウザにだけ保存し、本番の実行では使わない
- 実行の途中経過: テスト実行のあいだは、ステップの状態（まだ・実行中・待機中・成功・失敗・飛ばした）をグラフに流し、動いているステップを光らせる。`llm` の返答は少しずつ表示し、経過時間と（終わったら）トークン数も出す

実行履歴は SQLite（`.tasuki/runs.sqlite`、`RUNS_DB` で変えられる）に残すので、再起動しても消えない。画面には直近 50 件を出し、残すのは直近 1000 件まで。`RUNS_DB=memory` ならメモリにだけ持つ。Cloud Run のファイルはメモリの上にあるので、別に動かす Worker はたいてい `RUNS_DB=memory` でいい

YAML をエディタで直接書き換えても、Slack からの起動と画面にはすぐ反映される。定期実行の登録だけは画面から保存したときに更新されるので、直接書き換えたら再起動する（`tasuki dev` はフォルダを見張るので要らない）。

画面には認証が無い。既定では `127.0.0.1` でだけ待ち受ける。他の端末から開けるようにはしないこと。

定義をリポジトリで管理し、変更は PR だけで行いたいときは、`UI_READ_ONLY=true` で画面を読み取り専用にする。

- 作成・保存の操作を出さず、API への作成・保存のリクエストは 403 で断る。エディタは読むだけになる
- テスト実行はできるが、送られた定義ではなく保存されている定義で動かす（画面から任意の定義を実行させないため）。変えられるのはトリガー入力だけ
- 読み取り専用でも認証は無く、外に出す前提ではない。テスト実行では保存されている定義の `http`（GET と `sendInTest: true` のもの）と `llm` が実際に動き、トリガー入力がそこに展開される。読み取り専用にしても、他の端末から開けるようにはしないこと
- 画面から保存しないので、定期実行の登録はリポジトリの変更を取り込んだあと再起動するまで変わらない（`tasuki dev` はフォルダを見張るので、すぐ変わる）

## 部品ごとに分けて動かす

`pnpm dev` / `pnpm start` は全部を 1 プロセスで動かす。本番では部品ごとに別のサービスにできる。

| 部品    | 入口                          | すること                                                                                                                                 |
| ------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway | `apps/gateway/src/main.ts`    | Slack のイベント・定期実行・Webhook を受け、それぞれを Job（どのワークフローを、どの入力で）にしてキューに積む。ワークフローは動かさない |
| Worker  | `apps/worker/src/main.ts`     | `POST /jobs` で Job を受け、そのとき保存されている定義で動かす                                                                           |
| Studio  | （今は 1 プロセス版の中だけ） | 画面とテスト実行（見るだけの画面は Cloudflare に別の Worker で出せる）                                                                   |

どの受け口も、Job を積み終えてから応答する。`QUEUE=cloud-tasks` で Cloud Tasks を使い、既定の `memory` は同じプロセスの中で動かす。

| 環境変数                      | 使うもの              | 意味                                                                                                    |
| ----------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| `QUEUE`                       | Gateway・1 プロセス版 | `memory`（既定）か `cloud-tasks`。Gateway だけで動かすときは `cloud-tasks` にする                       |
| `CLOUD_TASKS_QUEUE`           | Gateway               | `projects/<project>/locations/<location>/queues/<queue>`                                                |
| `WORKER_URL`                  | Gateway               | Worker の `https://.../jobs`                                                                            |
| `WORKER_TOKEN`                | Gateway・Worker       | 32 文字以上の合言葉。`x-tasuki-token` で送る。Worker はこれが無いと起動しない                           |
| `CLOUD_TASKS_SERVICE_ACCOUNT` | Gateway               | 設定すると、この service account の OIDC トークンをタスクに付ける（Worker 側の Cloud Run の認証を通す） |
| `EXTERNAL_SCHEDULER`          | Gateway・1 プロセス版 | `true` でプロセスの中の cron を止める（定期実行を Cloud Scheduler から起こすとき）                      |

- Gateway は Cloud Tasks のアクセストークンをメタデータサーバーから取るので、GCP（Cloud Run など）の上で動かす
- Worker はワークフローが失敗しても 200 を返す。失敗は実行の結果で、送り直すと副作用が重なるため。キューの最大試行回数はそれを踏まえて決める。Cloud Tasks は Worker の応答を dispatch deadline（既定 10 分）まで待つので、長い `wait` を使うならそれより長くする
- スラッシュコマンドの失敗は、Worker がコマンドの `response_url` に返す
- Worker は `PORT`（既定 3200）と `HOST`（既定 127.0.0.1）で待ち受ける。Cloud Run では `HOST=0.0.0.0` にする
- Cloud Run は 1 サービスに 1 ポートしか通さない。Slack の HTTP と Webhook は別のポートで待ち受けるので、Cloud Run では Webhook の受け口を別の Gateway のサービスにする（Slack の環境変数なし、`WEBHOOK_PORT` をコンテナのポート、`WEBHOOK_HOST=0.0.0.0`）
- 積んだ実行どうしは互いを待たない。5 分かかるワークフローを毎分の定期実行にすると、5 本が同時に動く
- 定期実行を Cloud Scheduler で起こすなら、Gateway に `EXTERNAL_SCHEDULER=true` を設定し、Cloud Scheduler から Worker に `x-tasuki-token` ヘッダーと `{"workflowId":"daily-report","source":"schedule","trigger":{"channel":"C0123456789"}}` のような本文で `POST /jobs` を送る

|          | ローカル                           | 本番（例）                                                                                                                |
| -------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Slack    | Socket Mode                        | HTTP（`SLACK_MODE=http`）                                                                                                 |
| キュー   | 同じプロセスの中（`QUEUE=memory`） | Cloud Tasks                                                                                                               |
| 定期実行 | プロセスの中の croner              | Cloud Scheduler → Worker（`EXTERNAL_SCHEDULER=true`）                                                                     |
| 秘密の値 | `.env`                             | Secret Manager から環境変数で渡す                                                                                         |
| 定義     | `workflows/`                       | イメージに入れた `workflows/`（どのサービスも同じ定義を読む）                                                             |
| 実行履歴 | SQLite のファイル（`RUNS_DB`）     | Worker はそれぞれ自分の SQLite に書くので、別に動かした Worker の実行は画面に出ない。共有の保存先（Cloud SQL など）は今後 |

## 開発

```sh
pnpm check       # Biome（format と lint）
pnpm typecheck
pnpm test
pnpm build:cli && pnpm test:cli    # パッケージを作り、一時フォルダに入れて起動まで確かめる
pnpm test:cloudflare  # 同じパッケージを手元の Workers の環境で動かす
pnpm dev:studio  # 画面のファイルが変わるたびに studio-dist/ へ書き出し直す
```

サーバーは Hono（`/api` 以下の JSON の API）、画面は `apps/studio/src/web/` の React（エディタは CodeMirror、グラフは React Flow）で、`pnpm build:studio` が `studio-dist/` にまとめる。`pnpm dev` は先にこれを書き出す。`pnpm start` は書き出し済みの `studio-dist/` を配るだけ（本番のイメージに esbuild を入れなくていいように）なので、デプロイの前に `pnpm build:studio` を通す。ブラウザのデモは、同じ画面をページの中で動く API につないでいる。

リポジトリは pnpm の workspace で、部品ごとのパッケージに分けてある（分けて動かすときは「部品ごとに分けて動かす」を参照）。

| パッケージ        | 中身                                                                           |
| ----------------- | ------------------------------------------------------------------------------ |
| `packages/core`   | ワークフローの定義（スキーマ）・エンジン・定義の保存先・実行履歴・Job のキュー |
| `packages/llm`    | `llm` ステップから呼ぶ Claude API の client と同時実行の上限                   |
| `apps/gateway`    | Slack・定期実行・Webhook を受けて Job をキューに積む                           |
| `apps/studio`     | 画面。JSON の API（`src/server/`）と React の画面（`src/web/`）                |
| `apps/worker`     | キューから届いた Job を受けて、ワークフローを動かす                            |
| `apps/site`       | 紹介ページと、ブラウザだけで動くデモ                                           |
| `apps/standalone` | Gateway・Studio・Worker を 1 プロセスで動かす                                  |
| `apps/cloudflare` | Cloudflare Workers で受け、Workflows で動かす入口                              |
| `apps/cli`        | `tasuki` コマンド。上の全部を 1 つのパッケージにまとめる                       |
