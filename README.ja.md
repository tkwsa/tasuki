# tasuki

[![CI](https://github.com/tkwsa/tasuki/actions/workflows/ci.yml/badge.svg)](https://github.com/tkwsa/tasuki/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Demo](https://img.shields.io/badge/demo-tasuki.tkwsa.dev-orange)](https://tasuki.tkwsa.dev/demo/)

[English](README.md) | 日本語

駅伝の襷のように、ステップが前の結果を次へ渡していく Slack のワークフロー。

YAML で定義したワークフローを Slack App で動かし、ブラウザで閲覧・編集・テスト実行できる。手元のほか、Cloudflare Workers などに載せて常時動かすこともできる。

- ワークフローは `workflows/*.yaml` に 1 ファイル 1 本で置く。画面で保存すると、このファイルが書き換わる
- Slack とは既定では Socket Mode でつなぐので、公開 URL は要らない（HTTP の Events API でも受けられる）
- Slack のトークンが無くても、画面とテスト実行は動く

## 手元で試す

Node.js 24 以上と pnpm が要る。Slack のトークンは無くていい。

```sh
git clone https://github.com/tkwsa/tasuki.git
cd tasuki
pnpm install
pnpm dev               # http://127.0.0.1:3000
```

`workflows/` に入っているサンプルを、画面で見たりテスト実行したりできる。インストールせずに見るだけなら[デモ](https://tasuki.tkwsa.dev/demo/)がある。

## 自分のリポジトリで使う

使う側のリポジトリには、定義と設定だけを置く。レジストリにはまだ公開していないので、tasuki のリポジトリで tgz を作り、それを入れる。

1. tasuki のリポジトリで tgz を作る（`apps/cli/tasuki-<version>.tgz` に書き出される）

   ```sh
   pnpm pack:cli
   ```

2. 隣に自分のリポジトリを作り、tgz を中に置いて入れる

   ```sh
   mkdir ../my-workflows && cd ../my-workflows
   git init
   pnpm init
   mkdir vendor
   cp ../tasuki/apps/cli/tasuki-0.1.0.tgz vendor/
   pnpm add ./vendor/tasuki-0.1.0.tgz
   ```

3. 要るファイルを置く。サンプルの定義（`workflows/hello.yaml`）・`scripts`・`.gitignore`・Slack App のマニフェスト・`.env.example` ができる。すでにあるファイルは上書きせず、`package.json` と `.gitignore` には足りないものだけを足す

   ```sh
   pnpm exec tasuki init
   ```

4. `pnpm dev` で起動し、http://127.0.0.1:3000 を開く。定義は `workflows/` に足していく（書き方は「[ワークフローの書き方](#ワークフローの書き方)」）

環境変数を使うときは、`.env.example` を `.env` に写して書く。

- `tasuki dev` と `tasuki start` は、実行したフォルダの `workflows/` と `.env` を使う。環境変数は `.env.example` と同じ
- `tasuki dev` は `workflows/` を見張り、ファイルを直接書き換えたときも定期実行を登録し直す。`tasuki start` では、直接書き換えたら再起動する（画面での保存はどちらでも反映される）
- tgz もコミットする（リポジトリの外のパスは、ほかの人や CI の環境に無い）

### tasuki を更新する・戻す

1. 新しい tgz を、**前と違うファイル名**で `vendor/` に置く（例: `tasuki-0.1.0-<コミット>.tgz`。同じ名前だと、中身が変わっても入れ直されないことがある）
2. `package.json` の `tasuki` のパスを書き換えて `pnpm install` する
3. `pnpm dev` で定義にエラーが出ないかを見て、使うワークフローをテスト実行する。Cloudflare で動かしているなら `pnpm run deploy --dry-run` も通す
4. tgz・`package.json`・ロックファイルを 1 つのコミットにまとめる

戻すときは、そのコミットを `git revert` して `pnpm install` し、動かし直す（Cloudflare なら push する）。定義は `workflows/` にあるので、tasuki を入れ替えても書き換わらない。

- まだ 0.x なので、定義の書き方の互換は約束していない。今の版で読めない定義は、画面にエラーが出て、Cloudflare ではデプロイの前に止まる。手元や自分のサーバーでは、その定義だけが動かない（ほかは動く）ので、画面で確かめる
- 新しい版で足した書き方（ステップの種類や項目）を使った定義は、前の版では読めないか、その項目が無視される。戻すときは定義も一緒に戻す
- `tasuki init` が置いたファイル（`wrangler.jsonc` や Slack App のマニフェストなど）は、更新しても変わらない。新しい版で設定が増えたら、自分で足す
- 入れ替えても実行履歴は消えない（`RUNS_DB=memory` を除く）

## Slack につなぐ

1. [Slack API](https://api.slack.com/apps) で「Create New App」→「From an app manifest」を選び、[`slack-app-manifest.yaml`](slack-app-manifest.yaml) を貼り付ける。自分のリポジトリでは `tasuki init` が置いたほうを使い、コマンドで動くワークフローがあれば `slash_commands` に書く
2. 「Basic Information」→「App-Level Tokens」で `connections:write` のトークン（`xapp-`）を作り、`.env` の `SLACK_APP_TOKEN` に書く
3. ワークスペースにインストールし、「OAuth & Permissions」の Bot User OAuth Token（`xoxb-`）を `.env` の `SLACK_BOT_TOKEN` に書く
4. 使うチャンネルに App を招待し、`pnpm dev` を起動し直す

スラッシュコマンドは Slack 側にも登録が要る。ワークフローでコマンドを増やしたら、マニフェストにも足して App を更新する。

Slack が同じイベントを送り直しても、ワークフローごとに 1 回しか動かさない（イベントの id で見分ける）。HTTP では、受けたイベントを積めなければエラーを返し、Slack の送り直しで動かす。Socket Mode は先に応答するので、積めなかったイベントは送り直されない。スラッシュコマンドは送り直しに頼れないので、積めなければ打った本人に知らせる。

## 常時動かす

`pnpm dev` を動かしている間だけ Slack に応答する。常時動かすなら、次のどちらかにする。

| 置き場所           | 向いているとき                                                                | 手順                                               |
| ------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Cloudflare Workers | サーバーを管理したくない。push でデプロイし、画面はログインした人にだけ見せる | [docs/cloudflare.ja.md](docs/cloudflare.ja.md)     |
| 自分のサーバー     | 常駐できるサーバーか、Cloud Run などのコンテナの環境がある                    | [docs/self-hosting.ja.md](docs/self-hosting.ja.md) |

動かし方によって、二重に動かさない仕組みや、途中で止まったときの扱いが違う。選ぶ前に[保証することの違い](docs/guarantees.ja.md)を見ておく。

## サンプル

`workflows/` に入っているもの。[デモ](https://tasuki.tkwsa.dev/demo/)でも、ほぼ同じものを英語で動かせる。

| 定義               | 起動                    | 見どころ                                                                                                       |
| ------------------ | ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `hello`            | メッセージ              | スレッドで返事する、一番小さい形                                                                               |
| `ask`              | メンション              | 受けた文を返す                                                                                                 |
| `github-status`    | `/gh-status`            | HTTP で取って投稿する。失敗したら `onError` で知らせる                                                         |
| `daily-report`     | 平日 9 時               | 定期実行。`channel` を自分のチャンネルに変えて使う                                                             |
| `github-incidents` | `/gh-incidents`         | `filter`・`loop` でそろえた内容を、`llm` で要約する                                                            |
| `recent-incidents` | `/gh-recent`            | `latest-incidents` を `workflow` で呼び、`list` で並べ替えて絞った結果を使う                                   |
| `alert-triage`     | 監視ツールの Slack 通知 | `[ALERT` か `[FIRING` で始まる bot の投稿を `llm` に読ませる。`pattern` は通知の文に合わせて変える             |
| `ci-failure`       | GitHub の Webhook       | GitHub Actions の失敗したジョブを `http` と `loop` で集め、`llm` に読ませて投稿する。`channel` は 2 か所変える |

テスト実行は、既定では外部を呼ばない。

- `alert-triage` は、API キーも料金も無しで最後まで試せる
- `github-` で始まるものと `recent-incidents`・`ci-failure` は、`http` の応答が空になるので、途中で終わるか失敗する。応答の要るステップの出力を固定するか、「実際に呼ぶ」に切り替えて試す（`github-incidents` と `ci-failure` では Claude API の料金もかかる）。`ci-failure` の見本の入力は架空のリポジトリなので、「実際に呼ぶ」では、入力の `payload` の値を、GitHub の配信の画面にある Payload に置き換える
- デモでは作り物の応答が返るので、どれも最後まで動く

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

| type         | n8n でいうと                                 | 項目                                                                                                                                                                 | 出力                                                                                                |
| ------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `template`   |                                              | `text`                                                                                                                                                               | `{ text }`                                                                                          |
| `http`       | HTTP Request                                 | `url` `method`（既定 GET） `headers` `body` `sendInTest`（既定 false） `crossOriginRedirects`（既定 false）                                                          | `{ status, ok, body }`。JSON なら body はオブジェクト。4xx/5xx は失敗                               |
| `slack.post` | Slack                                        | `text` `channel`（既定はトリガーのチャンネル） `thread`（true でトリガーのスレッドに返信）                                                                           | `{ channel, ts }`                                                                                   |
| `set`        | Edit Fields (Set)                            | `values`（中の文字列をテンプレートとして描画したもの）                                                                                                               | `values` を描画したもの                                                                             |
| `filter`     | Filter                                       | `condition`                                                                                                                                                          | `{ passed }`。偽なら残りのステップを飛ばして終える（失敗ではない）                                  |
| `loop`       | Loop Over Items                              | `items`（配列になるテンプレート） `steps`（要素ごとに動かすステップ）                                                                                                | 要素ごとの `{ <中のステップ id>: 出力 }` の配列                                                     |
| `wait`       | Wait                                         | `seconds`（3600 まで）                                                                                                                                               | `{ waitedSeconds }`                                                                                 |
| `approval`   | Wait（Send and Wait for Response）           | `text`（3000 文字まで） `channel` `thread`（どちらも `slack.post` と同じ） `approvers`（押せる人のユーザー ID。20 人まで） `timeoutMinutes`（既定 1440、10080 まで） | `{ decision, user, channel, ts }`。却下か期限切れなら残りのステップを飛ばして終える（失敗ではない） |
| `llm`        | AI（Anthropic）                              | `prompt` `system` `model`（既定 claude-opus-5-5） `maxTokens`（既定 4096） `effort` `timeoutSeconds`（既定 60） `maxRetries`（既定 1）                               | `{ text, model, stopReason, usage }`                                                                |
| `fail`       | Stop and Error                               | `message`                                                                                                                                                            | なし。`message` を描画した文で実行を失敗にし、残りを飛ばす                                          |
| `list`       | Sort / Limit / Remove Duplicates / Split Out | `items`（配列になるテンプレート） `unique` `sort` `limit` `pluck`（どれか 1 つ以上）                                                                                 | 加工した配列                                                                                        |
| `workflow`   | Execute Workflow                             | `workflow`（呼ぶワークフローの id） `input`（呼んだ先の `trigger` になる値）                                                                                         | 呼んだ先の `{ <ステップ id>: 出力 }`。呼んだ先が失敗したら失敗                                      |
| `datetime`   | Date & Time                                  | `value`（ISO 8601 か UNIX 秒。省略すると今） `add`（`days` `hours` `minutes` `seconds`） `timezone`（既定 UTC）                                                      | `{ iso, unix, timezone, date, time, datetime, year, month, day, hour, minute, second, weekday }`    |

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
- `approval` は「承認」「却下」のボタンを付けて投稿し、押されるまで待つ。決まるとボタンは消え、誰が押したかが残る。二度押しても続きは 1 回だけ動く
  - `approvers` を省くと、投稿が見える人なら誰でも押せる。大事な操作の前には必ず書く
  - Slack App で「Interactivity」を有効にする（[手順](docs/guarantees.ja.md#人の承認を待つ)）。有効でないと、押しても届かず期限切れになる
  - `loop`・`workflow`・`onError` のあるワークフローには書けず、ほかのワークフローからも呼べない。Worker を分ける構成では使えない
  - テスト実行では待たず、承認されたことにして続ける
- `llm` の prompt に `{{ env.* }}` を入れない。返答の中で形を変えられると伏せ字にならず、Slack にも実行結果にも残る
- `llm` は Claude API を呼ぶ。認証は `ant auth login`（ブラウザでサインイン）か、環境変数 `ANTHROPIC_API_KEY`。安全上の理由で断られたときは、API 側の既定のフォールバック先のモデルで続ける。それでも断られたら失敗にする
- `llm` の返答が `maxTokens` で切れたら失敗にする（途中で切れた文を投稿しない）。`timeoutSeconds` は 1 回の試行ごとの上限で、再試行するとおよそ (`maxRetries` + 1) 倍に、再試行の前の待ち（レート制限なら API が指定する秒数）を足した時間がかかる。その間は下の同時実行の枠を 1 つ使い続ける。文脈長の上限で切れたときも失敗にする
- `llm` の呼び出しには、回数・同時実行・トークン・1 日の推定予算の上限がある（下の「[LLM の上限](#llm-の上限)」）

文字列の中の `{{ path }}` は、`trigger.*` `steps.<ステップ id>.*` `env.*` の値で置き換わる。

- Slack の入力を URL や JSON に埋め込むときは、フィルタでエスケープする。`{{ trigger.text | url }}` は URL 用、`{{ trigger.text | json }}` は JSON の値（引用符付き）になる。そのまま埋め込むと、入力でクエリや JSON を書き換えられる
- API トークンなどは YAML に書かず、`WF_` で始まる環境変数に置いて `{{ env.WF_API_TOKEN }}` で引く。`WF_` 以外（Slack のトークンなど）は引けない。4 文字以上の値は、実行結果の画面とログで `***` になる
- 編集・削除やスレッドからのチャンネル同時投稿など、subtype 付きのメッセージでは起動しない（Webhook などからの bot の投稿 `bot_message` は除く）
- bot の投稿（監視ツールのアラートなど）では、既定では起動しない。`message` / `mention` トリガーに `bots: true` を書くと起動し、`trigger.bot` に投稿元の bot id が入る。tasuki 自身の投稿では、無限ループを防ぐため `bots` に関わらず起動しない。ただし `bots: true` のワークフローが Webhook や別の bot を経由して同じチャンネルに投稿すると、自分の投稿としては捨てられずにループしうる。そのため bot の投稿での起動は、ワークフローとチャンネルの組ごとに 1 分 5 回までにしている（超えた分は起動せずログに残す）
- bot の投稿では、`message` の pattern を本文に添付（attachments）の pretext / title / text（無ければ fallback）をつなげた文に当てる。アラートは本文が空で添付にだけ中身があることが多いため。`trigger.text` もこの文になる。人の投稿と `mention` は今までどおり本文だけ

### LLM の上限

環境変数で変える。書き間違えた値では起動しない（Cloudflare では、その実行が失敗になる）。

| 環境変数                 | 既定         | 意味                                                                                                                                     |
| ------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `LLM_MAX_CALLS_PER_RUN`  | 20           | 1 回の実行で呼べる回数。`loop` の中と `workflow` で呼んだ先も数え、SDK の再試行は数えない                                                |
| `LLM_MAX_TOKENS_PER_RUN` | なし         | 1 回の実行で使えるトークン（入力と出力の合計）                                                                                           |
| `LLM_MAX_CONCURRENCY`    | 4            | 1 つのプロセスで同時に走る数（Cloudflare では 1 回の実行の中だけ）                                                                       |
| `LLM_SHARED_CONCURRENCY` | なし         | 全体で同時に走る数                                                                                                                       |
| `LLM_DAILY_BUDGET_USD`   | なし         | 全体の、1 日（UTC。日本時間の 9 時に切り替わる）の**推定**予算（ドル）                                                                   |
| `LLM_MAX_WAIT_SECONDS`   | 300          | 枠が空くのを待つ時間。過ぎたら呼ばずに失敗にする。86400 まで。プロセスの枠と全体の枠で別々に数え、`timeoutSeconds` には含まれない        |
| `LLM_PRICES`             | 組み込みの表 | 予算の計算に使う単価（100 万トークンあたりのドル）。`{"claude-opus-5-5": {"input": 4, "output": 20}}` の形で、書いたモデルだけ置き換える |

「全体」は、同じ記録を見る範囲のこと。Cloudflare では D1 を共有するすべての実行、自分のサーバーでは `RUNS_DB` の同じファイルを使うプロセス。台ごとにファイルが別なら共有されない。`RUNS_DB` が Firestore のときは使えず、設定すると起動しない。

**推定予算は、請求額の上限ではない。** 請求を確実に止めたいときは、Claude Console の側でも上限を設定する。

- 呼ぶ前に多めの額を予約し、終わったら実際のトークン数で直す。予約は、入力の文字のバイト数をトークン数とみなし、出力は `maxTokens` いっぱい、再試行もすべて使う前提の額。そのため、予算の残りが少ないと、実際には足りる呼び出しも止まる
- 時間切れや 5xx、途中で止めた呼び出しは、費用がかかったか分からないので予約した額のまま数える。4xx で断られたときと、認証情報が無くて送れなかったときは 0 にする
- 予約は、頼んだモデルの単価で計算する。安全上の理由で断られてほかのモデルが答えると、両方の分がかかり、予約を超えることがある（精算では、断ったモデルの分も足す）
- 精算した額が実際より少なくなるのは、SDK の再試行の前の試行に費用がかかっていたときと、割り増しの料金（単価の表に無いもの）がかかったとき
- 単価の表に無いモデルは、予算を確かめられないので呼ばない。`LLM_PRICES` に足す。答えたモデルが表に無いときは予約した額のまま数え、`llm.price_unknown` を残す
- 全体の枠は 1〜10 秒おきに確かめる。先に待ち始めたものが先に取れるとは限らない
- Worker が途中で落ちても、枠は期限（`timeoutSeconds` + 60 秒を試行の回数だけ足し、30 秒の余裕を加えた時間）で空く。予約した額は残る
- 記録に届かなければ、呼ばずに失敗にする。終わったあとの精算だけが届かなければ、結果はそのまま使い、`llm.settle_failed` を残す
- 模擬の実行（外部を呼ばないテスト）は、全体の枠も予算も使わない。回数は数える
- 失敗した理由は、履歴のステップと `run.finished` の `failure` に出る。`llm-calls` `llm-tokens`（1 回の実行の上限）、`llm-wait`（待ちきれなかった）、`llm-budget`（予算）、`llm-limit-unavailable`（記録に届かない）、`llm-api`（呼んだが失敗したか、断られたり途中で切れたりした）

### HTTP のリダイレクト

`http` ステップは、同じオリジン（プロトコル・ホスト・ポートが同じ）へのリダイレクトだけを 5 回まで追う。別のオリジンへ移る応答は失敗にし、エラーに移り先のオリジンを出す（パスとクエリは秘密が入りうるので出さない）。移り先をブラウザなどで確かめて URL を書き換えるか、ファイルのダウンロードのように移り先が毎回変わるなら、そのステップに `crossOriginRedirects: true` を書く。

- `true` でも、別のオリジンへ渡すヘッダーは `Accept` `Accept-Language` `User-Agent` だけ。`Authorization` も `X-API-Key` のような独自のヘッダーも渡さない
- 別のオリジンへは GET しか送らない。POST などは 303（POST は 301 / 302 も）で GET に変わるときだけ追い、ボディは渡さない。移り先にも書き込みたいなら、ステップを分ける
- https から http へは、`true` でも移らない
- 以前の版は、別のオリジンへも追っていた。`http://` や `www` の無い URL など、移り先のある URL を書いていると失敗に変わるので、更新したら移り先の URL に書き換える。`HTTP_ALLOWED_HOSTS` を書いていないときに追う回数も、20 回から 5 回に減った

### HTTP の宛先を絞る

`http` ステップは、既定ではどこへでも送れる。URL に Slack の入力などを埋め込むワークフローがあるなら、`HTTP_ALLOWED_HOSTS` で送ってよい宛先を決める。決めた宛先以外は、本番でもテスト実行でも（送らないときも）失敗にする。

```bash
HTTP_ALLOWED_HOSTS="api.github.com, *.example.com, http://internal.example:8080"
```

- 書かなければ https で、ポートは既定のもの。http や別のポートは、上のように書く。`*.example.com` は下のサブドメインだけで、`example.com` は含まない
- リダイレクト先も 1 回ずつ確かめる。ここに書いた宛先でも、別のオリジンへ移るには `crossOriginRedirects` が要る
- 見るのは URL の名前だけで、名前が指す IP アドレスは確かめない。許可した名前の DNS を他人が変えられるなら、ネットワークの側でも塞ぐ。信頼できない人が定義を編集できる環境でも同じ
- 応答は、宛先を絞らなくても 10 MB を超えたら失敗にする。`HTTP_MAX_RESPONSE_BYTES` で変えられる
- `llm` と `slack.post` には効かない

### Webhook（GitHub）で受ける

`webhook` トリガーのワークフローは、外のサービスからの配信で動く。今は GitHub だけ。

```yaml
trigger:
  type: webhook
  provider: github
  events: [push, issues.opened] # 省略すると全部のイベントで動く
  secretEnv: WEBHOOK_SECRET_GITHUB # Webhook の secret を入れた環境変数
```

1. `WEBHOOK_PORT`（と `WEBHOOK_HOST`、既定は 127.0.0.1）を設定すると受け口が開く。配信先は `/webhooks/<ワークフローの id>`
2. GitHub のリポジトリの設定で、その URL・content type `application/json`・`WEBHOOK_SECRET_GITHUB` と同じ secret で Webhook を足す

- `X-Hub-Signature-256` が合わない配信は 401 で断る。secret の環境変数が無いワークフローは動かさない（503）
- `ping` と `events` に無いイベントは、何も動かさずに 202 を返す。`events` にはイベント名（`issues`）か、イベントと action（`issues.opened`）を書く
- 512 KB を超える本文は断る（payload を Job に載せて積むので、Cloud Tasks のタスクの上限 1 MB に収める）。`WEBHOOK_PORT` は画面の `PORT` とも `SLACK_PORT` とも別にする
- secret は `WEBHOOK_SECRET_` で始まる環境変数に置く。署名を確かめるためだけに使い、テンプレートからは引けない。以前からの `WF_` で始まる名前も使えるが、どのワークフローのテンプレートからも `{{ env.WF_... }}` で読めるので、`WEBHOOK_SECRET_` に移すほうがいい
- 同じ配信（`X-GitHub-Delivery`）は 1 回しか動かさない。GitHub の「Redeliver」は同じ id で届くので、積めなかった配信は動かし直せるが、一度動いた配信はもう一度は動かない（失敗していても）。もう一度動かすには、新しいイベントを起こす。動いた配信を覚えている長さは動かし方で変わる（[自分のサーバー](docs/self-hosting.ja.md)・[Cloudflare](docs/cloudflare.ja.md)）

## ログ

1 つの出来事を 1 行で出す。`jobId`（受けて積むまで）と `runId`（実行と履歴）は同じ値なので、1 つの id で受けてから終わるまでを追える。

| `event`                                 | 意味                                                                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `job.queued`                            | 受けたイベントを積んだ                                                                                                                                                                               |
| `job.duplicate` / `job.already_ran`     | 同じイベントがもう一度届いたので、動かさなかった                                                                                                                                                     |
| `job.enqueue_failed`                    | 積めなかった。Slack の HTTP では再送され、定期実行は 1 回やり直す（あとに同じ id の `job.queued` があれば積めている）                                                                                |
| `job.throttled`                         | bot の投稿での起動が上限を超えたので、動かさなかった                                                                                                                                                 |
| `job.version_changed`                   | 積んだあとに定義が変わっていた（warn）。`queuedVersion` は積んだときの版、`version` は今の版                                                                                                         |
| `run.started` / `run.finished`          | 実行の始まりと終わり。`status` が `failed` なら `stepId` と `error` に理由、`llm` の失敗なら `failure` に種類が出る                                                                                  |
| `run.history_failed`                    | 実行は終わったが、履歴に残せなかった。`status` は実行の結果                                                                                                                                          |
| `run.interrupted`                       | 実行が途中で切れた。外への投稿などが済んだかは分からないので、自動では動かし直さない                                                                                                                 |
| `approval.received`                     | 承認のボタンが押され、実行に届けた。効くのは最初の 1 回だけなので、どう決まったかは `approval.decided` で見る                                                                                        |
| `approval.decided`                      | 承認・却下・期限切れのどれかに決まった。`decision` と `user`                                                                                                                                         |
| `approval.denied` `approval.too_late`   | 押せる人に入っていない人が押した / もう待っていないものが押された。どちらも何も動かさない                                                                                                            |
| `approval.unavailable`                  | `approval` を使えないか、待ちきれない構成で動いている                                                                                                                                                |
| `approval.reply_failed`                 | 押した本人への返事を送れなかった                                                                                                                                                                     |
| `job.claim_failed`                      | 同じ Job をもう動かしたか確かめられなかった。`RUNS_DB` を Firestore にしているか、Worker を分けていれば、動かさずにキューの送り直しを待つ（`QUEUE=memory` では送り直されず、そのイベントは失われる） |
| `job.state_failed` / `job.sweep_failed` | Job の状態を書けなかった / 途中で切れた Job を探せなかった。実行の結果は変わらない                                                                                                                   |
| `state.not_shared`                      | Cloud Run で `RUNS_DB` がファイルかメモリのまま（warn）。台ごとに別の記録になる                                                                                                                      |
| `llm.price_unknown`                     | 答えたモデルの単価が分からない（warn）。推定額は予約した額のまま残るので、`LLM_PRICES` に足す                                                                                                        |
| `llm.settle_failed`                     | LLM の枠を返せなかった（warn）。枠は期限で空き、推定額は多めのまま残る                                                                                                                               |
| `job.reply_failed`                      | 失敗をコマンドの本人に返せなかった                                                                                                                                                                   |
| `request.rejected`                      | 署名や合言葉が合わないか、鍵が無いので断った（自分のサーバーの `SLACK_MODE=http` では、署名の不一致は Bolt のログに出る）                                                                            |

- 本番の実行の失敗は error で出る（テスト実行の失敗は info）。始まりだけがあって終わりが無い `runId` は、途中で切れている
- 既定は読みやすい文で、`LOG_FORMAT=json` なら 1 行の JSON にする（Cloud Logging などで項目ごとに絞れる）。Cloudflare では既定が JSON
- トリガーの入力とステップの入出力の項目は無い。ただし、エラーの文（500 文字まで）に入った値は出る。`fail` の `message` に `{{ trigger.text }}` を書けば、投稿の本文がログに出る
- `WF_` と `WEBHOOK_SECRET_` の環境変数、Slack・Anthropic などのトークンは、エラーの文に入っていても `***` にする。Bolt などのライブラリが直接出すログは対象外

### 定義の版

実行ごとに、動かした定義の版を履歴とログ（`run.started` / `run.finished` の `version`）に残す。`workflow` ステップで呼んだ先の版も、そのステップに残る。

- 版は YAML の中身だけで決まり、`git hash-object workflows/<id>.yaml` と同じ値になる。`git log --find-object=<版>` で、その定義が入ったコミットを探せる（リポジトリには LF の改行で入れておく）。画面には先頭の 7 文字を出し、カーソルを合わせると全体が出る
- **受けてから動かすまでに定義が変わっていたら、動かさずに失敗にする**（画面では「定義が変わった」、コマンドなら本人にも返す）。どちらの定義で動くのか分からないまま投稿などをしないため。このとき履歴に残るのは、受けたときの版。新しいイベントで起動し直せば、新しい定義で動く（GitHub の「Redeliver」は同じ配信なので動かず、定期実行は次の予定まで動かない）。今の定義で動かしてよければ `RUN_OTHER_VERSION=true` にする
- 確かめるのは最初のワークフローだけ。`workflow` で呼ぶ先は、動かすときの定義を使う。自分のサーバーの cron や Cloud Scheduler が積む定期実行には版が無いので、今の定義で動く
- 画面では、バーに保存されている定義の版、実行結果にその実行の版を出す。版が違う実行はそのことを知らせ、グラフには重ねない。テスト実行の途中やあとで定義を書き換えたときも同じで、実行したときの定義に戻せばまた重なる。この記録が付く前の実行は「版の記録なし」と出し、今までどおりグラフに重ねる

## 画面

画面（Studio）はペインに分かれていて、大きさを変えたり折りたたんだりできる。

- 左: ワークフローの一覧と定期実行の次回時刻。何も開いていないときは、中央に直近の実行を並べる
- 中央: YAML のエディタ。定義のエラーは該当する行に印を付け、エディタの下にも並べる（`UI_READ_ONLY=true` のときは閲覧だけ）
- 右: トリガーからステップまでを上から並べたグラフ。`loop` は中のステップを持つ枠、`onError` は別の列で描く。YAML を打つとすぐ変わり、エラーのあいだは最後に正しかったときのグラフを出す。ノードを押すと YAML の該当する行に飛ぶ。`if` は条件、`filter` は満たさなかったときに起きることをノードに書く。実行の状態は、色のほかに印と文字でも出す。長いワークフローは読める大きさのまま上から出すので、続きは動かして見る（左下のボタンで全体を収められる）
- グラフからの編集: 線の ＋ でその位置に、列の最後の枠でその列（`loop` の中や `onError` も）の最後にステップを足す。ドラッグで同じ列の中を並べ替える（スマホやタブレットでは、なぞるとグラフが動くので、上へ・下へのボタンで並べ替える）。ステップを押すと、右端に種類・項目・`if` のフォームが出て、並べ替え・複製・削除もできる。その下に、グラフに重ねている実行での状態・入力・出力も出る（`loop` の中は、失敗した回か、最後に動いた回）。テンプレートを書く項目では、そのステップから引ける値（トリガーの入力・前のステップの出力・`loop` の `item` など）を選んで `{{ }}` として入れられる。`if` と `filter` の条件は、組み合わせ（1 つ・すべて・どれか）と比べ方を選んで書ける。どの操作も YAML を書き換えるだけで、変えた所のほかのコメント・空行・書き方は残る（まれな書き方では、中身はそのままで字下げなどがそろうことがある。アンカー（`&`）を付けた値は、共有している所まで変わるので画面からは変えられない）。エディタの undo（とバーの ↶ ↷）で戻せる。YAML が読めないあいだは、グラフからの編集もテスト実行もできない
- 引けない値の検知: 並べ替え・削除・`id` の変更などで `{{ steps.… }}` の先が無くなると（後ろのステップや、別の `loop` の中を指したときも）、バーに件数、ノードに ⚠、YAML の行に印を出す。引けない値は空になるだけで定義としては正しいので、保存も実行もできる
- 見せ方: バーで「グラフ」（グラフとフォーム）・「分割」（全部）・「YAML」（エディタだけ）を切り替える
- スマホのような狭い画面では、一覧と中身を並べずに切り替え、「グラフ」か「YAML」のどちらかを出す。ステップの設定は、ノードを押したときだけグラフの下に出る
- 下: テスト用のトリガー入力、テスト結果、そのワークフローの直近の実行
- テスト実行: 保存前の定義（`UI_READ_ONLY=true` のときは保存されている定義）と、任意のトリガー入力（JSON）で動かす。`slack.post` は投稿せずに投稿内容だけを表示し、`wait` は待たない。`http` と `llm` をどうするかは、バーで選ぶ（選んだほうをブラウザに覚える）
  - **外部を呼ばない**（既定）: `http` は送らずに `{ status: null, ok: true, body: null, dryRun: true }` を、`llm` は呼ばずに決まった文を返す。料金はかからない。中身が空なので、それを `if` / `filter` / `loop` やほかの URL で読む後ろのステップは、本番と違う結果になりうる。中身が要るステップは出力を固定する
  - **実際に呼ぶ**: `http` は GET だけ実際に送る。POST などは送らない（書き込みや通知を試しに動かさないため。テスト実行でも送りたいステップには `sendInTest: true` を書く）。GET でも書き込みや通知になる API はあるので、そういう URL は試さない。`llm` は実際にリクエストする。料金がかかるときは、ボタンの横にそのことを出す。API（`POST /api/test`）を直接呼ぶときは、`"simulate": true` を付けなければこちらになる
- 実行結果: ステップごとの状態・時間・入出力。`loop` は要素ごとの結果も見られる
- テストとデバッグ: グラフでステップを選ぶと、右端のフォームに「このステップだけ試す」（前のステップは最後の実行の出力を使い、そのステップまで動かす。「実際に呼ぶ」で使える最後の実行が無ければ、前のステップも動く）と「ここまで実行」がある。「固定した出力」に JSON を書くか「最後の実行の出力を固定」を押すと、テスト実行でそのステップは動かさずにその値を出力にする（外部 API の結果を手で書けばモックになる。LLM の結果を固定して後ろのステップだけ直せる）。固定した出力はブラウザにだけ保存し、本番の実行では使わない
- 実行の途中経過: テスト実行のあいだは、ステップの状態（まだ・実行中・待機中・成功・失敗・飛ばした）をグラフに流し、動いているステップを光らせる。`llm` の返答は少しずつ表示し、経過時間と（終わったら）トークン数も出す。「止める」を押すか、画面を閉じるか別の画面へ移ると、テスト実行はそこで止まる（履歴には失敗として残り、`onError` は動かない）

実行履歴は SQLite（`.tasuki/runs.sqlite`、`RUNS_DB` で変えられる）に残すので、再起動しても消えない。画面には直近 50 件を出し、残すのは直近 1000 件まで。`RUNS_DB=memory` ならメモリにだけ持つ。Worker を何台も動かすときや Cloud Run では、[Firestore に置いて共有する](docs/self-hosting.ja.md#firestore-で共有する)

YAML をエディタで直接書き換えても、Slack からの起動と画面にはすぐ反映される。定期実行の登録だけは画面から保存したときに更新されるので、直接書き換えたら再起動する（`tasuki dev` はフォルダを見張るので要らない）。

画面には認証が無い。既定では `127.0.0.1` でだけ待ち受ける。他の端末から開けるようにはしないこと。

定義をリポジトリで管理し、変更は PR だけで行いたいときは、`UI_READ_ONLY=true` で画面を読み取り専用にする。

- 作成・保存の操作を出さず、API への作成・保存のリクエストは 403 で断る。エディタは読むだけになる
- テスト実行はできるが、送られた定義ではなく保存されている定義で動かす（画面から任意の定義を実行させないため）。変えられるのはトリガー入力だけ
- 読み取り専用でも認証は無く、外に出す前提ではない。「実際に呼ぶ」のテスト実行では保存されている定義の `http`（GET と `sendInTest: true` のもの）と `llm` が実際に動き、トリガー入力がそこに展開される。読み取り専用にしても、他の端末から開けるようにはしないこと
- 画面から保存しないので、定期実行の登録はリポジトリの変更を取り込んだあと再起動するまで変わらない（`tasuki dev` はフォルダを見張るので、すぐ変わる）

## 開発

```sh
pnpm check       # Biome（format と lint）
pnpm typecheck
pnpm test
pnpm build:cli && pnpm test:cli    # パッケージを作り、一時フォルダに入れて起動まで確かめる
pnpm test:cloudflare  # 同じパッケージを手元の Workers の環境で動かす
pnpm dev:trace   # pnpm dev と同じ。加えて、外への呼び出しのトレースを送る（下の説明）
pnpm dev:studio  # 画面のファイルが変わるたびに studio-dist/ へ書き出し直す
```

サーバーは Hono（`/api` 以下の JSON の API）、画面は `apps/studio/src/web/` の React（エディタは CodeMirror、グラフは React Flow）で、`pnpm build:studio` が `studio-dist/` にまとめる。`pnpm dev` は先にこれを書き出す。`pnpm start` は書き出し済みの `studio-dist/` を配るだけ（本番のイメージに esbuild を入れなくていいように）なので、デプロイの前に `pnpm build:studio` を通す。ブラウザのデモは、同じ画面をページの中で動く API につないでいる。

リポジトリは pnpm の workspace で、部品ごとのパッケージに分けてある（分けて動かすときは[docs/self-hosting.ja.md](docs/self-hosting.ja.md) を参照）。

| パッケージ        | 中身                                                                           |
| ----------------- | ------------------------------------------------------------------------------ |
| `packages/core`   | ワークフローの定義（スキーマ）・エンジン・定義の保存先・実行履歴・Job のキュー |
| `packages/llm`    | `llm` ステップから呼ぶ Claude API の client と同時実行の上限                   |
| `packages/gcp`    | Firestore で共有する Job の状態と実行履歴、GCP のアクセストークン              |
| `apps/gateway`    | Slack・定期実行・Webhook を受けて Job をキューに積む                           |
| `apps/studio`     | 画面。JSON の API（`src/server/`）と React の画面（`src/web/`）                |
| `apps/worker`     | キューから届いた Job を受けて、ワークフローを動かす                            |
| `apps/site`       | 紹介ページと、ブラウザだけで動くデモ                                           |
| `apps/standalone` | Gateway・Studio・Worker を 1 プロセスで動かす                                  |
| `apps/cloudflare` | Cloudflare Workers で受け、Workflows で動かす入口                              |
| `apps/cli`        | `tasuki` コマンド。上の全部を 1 つのパッケージにまとめる                       |

### 外への呼び出しを見る

`pnpm dev:trace` は、`http` ステップなど tasuki が外へ出す呼び出しのトレースを、OpenTelemetry で `localhost:4319` に送る。先に [hotaru](https://github.com/tkwsa/hotaru) をそこで動かしておくと、グラフで見られる。送り先は `tracing.env` で変える。画面や Webhook で受けたリクエストのトレースも送る。トレースにはホスト名と、呼び出し先の URL（コマンドへの返信用に Slack が発行するものも）が入るので、信頼できる送り先にだけ送る。

### 紹介ページとデモ

`apps/site/pages/` に紹介ページ（英語）を、`apps/site/src/demo/` にブラウザだけで動くデモを置いている。デモは `apps/site/src/demo/workflows/*.yaml`（英語のサンプル）を埋め込み、画面とエンジンをそのままブラウザで英語表示で動かす（エンジンのエラー文は日本語のまま）。Slack への投稿・HTTP・LLM は作り物の返答にし、外には出ない。編集はメモリにだけ残り、再読み込みで元に戻る。

```sh
pnpm build:site   # site-dist/ に書き出す
pnpm dev:site     # 書き出して http://127.0.0.1:8000 で配る（デモは /demo/）
```

Cloudflare Pages に置くときは、ビルドコマンドを `pnpm build:site`、出力先を `site-dist` にする。デモの中の画面は `/demo/#/workflows/hello` のように URL のハッシュで表すので、配信側の書き換え設定は要らない。
