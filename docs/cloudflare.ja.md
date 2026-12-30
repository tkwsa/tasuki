# Cloudflare Workers で常時動かす

[English](cloudflare.md) | 日本語

Slack の受け口・定期実行・Webhook を Cloudflare で動かし、GitHub に push するたびにデプロイする。上から順に進める。

| 役割                    | 使うもの                                      |
| ----------------------- | --------------------------------------------- |
| Slack・Webhook を受ける | Worker（`/slack/events`、`/webhooks/<id>`）   |
| ワークフローを動かす    | Workflows（失敗しても自動では動かし直さない） |
| 定期実行                | 毎分の Cron Trigger                           |
| 実行履歴                | D1（テーブルは最初に使うときに作る）          |
| 定義                    | デプロイのときに `workflows/` を同梱          |

先に要るもの:

- 「[自分のリポジトリで使う](../README.ja.md#自分のリポジトリで使う)」まで済んだリポジトリ（tgz は `vendor/` に置いてコミットする）
- Cloudflare と GitHub のアカウント、App を入れられる Slack のワークスペース

## 1. 設定ファイルを置く

1. 設定ファイルを置く。`wrangler.jsonc`（受け口）・`wrangler.studio.jsonc`（画面）・`slack-app-manifest.cloudflare.yaml` ができ、`scripts`・`.gitignore`・`pnpm-workspace.yaml` に足りないものが足される。すでにあるファイルは上書きしない

   ```sh
   pnpm exec tasuki init --cloudflare
   ```

2. `pnpm add -D wrangler` で足す（先に 1 をしないと、未承認のビルドスクリプトがあるとして pnpm が止まる）
3. `pnpm run deploy --dry-run` で確かめる。デプロイはせず、読めない定義があれば止まる
4. lockfile も含めてコミットし、GitHub に push する

## 2. GitHub とつないでデプロイする

Cloudflare の「Workers & Pages」→「Create application」→「GitHub」でリポジトリを選び、下の値でつなぐ。

| 項目            | 値                                            |
| --------------- | --------------------------------------------- |
| Worker の名前   | `wrangler.jsonc` の `name` と同じ（`tasuki`） |
| Build command   | 空のまま                                      |
| Deploy command  | `pnpm run deploy`                             |
| Preview command | `pnpm run deploy --dry-run`                   |

デプロイが終わったら、Worker の URL（`https://<Worker の名前>.<サブドメイン>.workers.dev`）を控える。開いても 404 になるのが正しい。D1 はこのとき作られる。

## 3. Slack App をつなぐ

1. `slack-app-manifest.cloudflare.yaml` の `WORKER_URL` を、控えた URL（`https://` を除く）に置き換える。コマンドで動くワークフローがあれば、`slash_commands` のコメントを外して書く
2. [Slack API](https://api.slack.com/apps) の「Create New App」→「From an app manifest」に貼り付け、ワークスペースにインストールする
3. Cloudflare の Worker の「Settings」→「Variables and Secrets」に、種類「Secret」で足してデプロイする

   | 名前                   | 値                                                        |
   | ---------------------- | --------------------------------------------------------- |
   | `SLACK_SIGNING_SECRET` | 「Basic Information」の Signing Secret                    |
   | `SLACK_BOT_TOKEN`      | 「OAuth & Permissions」の Bot User OAuth Token（`xoxb-`） |
   | `ANTHROPIC_API_KEY`    | `llm` ステップを使うときだけ                              |
   | `WF_*`                 | ワークフローから引くものがあるときだけ                    |
   | `WEBHOOK_SECRET_*`     | Webhook で受けるワークフローがあるときだけ                |

   `HTTP_ALLOWED_HOSTS` のような秘密でない設定は、`wrangler.jsonc` の `vars` に書く。管理画面で種類「Text」で足すと次のデプロイで消え、宛先の制限が外れる

4. Slack App の「Event Subscriptions」で、Request URL が Verified になっているかを見る。なっていなければ「Retry」を押す
5. 使うチャンネルに App を招待し、ワークフローを動かしてみる

手元の `pnpm dev` と同じチャンネルで使うなら、手元用と本番用で App を分ける。HTTP に切り替えた App は、手元の Socket Mode では受けられない。

## 4. 画面を載せる（任意）

定義と実行履歴を見るだけの画面を、受け口とは別の Worker で載せられる。編集とテスト実行はできない。[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) でログインした人だけが開ける。Access の設定が外れても中身が見えないよう、Worker でも Access の JWT を確かめる。

1. `wrangler.studio.jsonc` の `database_id` に受け口の D1 の ID を書き（Cloudflare の画面の「D1」→ `tasuki` で見る）、push する
2. 「2. GitHub とつないでデプロイする」と同じリポジトリを、もう一度つなぐ。Worker の名前は `tasuki-studio`、Deploy command は `pnpm run deploy:studio`、Preview command は `pnpm run deploy:studio --dry-run`。この時点では、開くと 503 になる
3. この Worker の「Access」→「Protect this Worker behind Access」で「All traffic」を選び、見てよい人だけを許可して「Apply Access」を押す
4. `wrangler.studio.jsonc` に下の 2 つを書いて push する。どちらも秘密の値ではない

   | 名前                 | 値                                                                                                                                   |
   | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
   | `ACCESS_TEAM_DOMAIN` | `https://<チーム名>.cloudflareaccess.com`                                                                                            |
   | `ACCESS_AUD`         | Zero Trust の「Access controls」→「Applications」→ このアプリの「Edit」→「Additional settings」にある Application Audience (AUD) Tag |

5. Worker の URL を開き、ログインすると画面が出ることと、シークレットウィンドウではログイン画面で止まることを確かめる

## 使い続けるとき

- 定義は両方の Worker に同梱する。`workflows/` を変えて main に push すると、どちらもデプロイし直される
- tasuki の更新と戻し方は「[tasuki を更新する・戻す](../README.ja.md#tasuki-を更新する戻す)」
- 手元で Workers の環境を試すときは、secret を `.dev.vars` に書いて `pnpm dev:cf`

## 失敗に気づく

**Workflows の成功は、ワークフローの成功ではない。** ステップが失敗しても、tasuki は失敗を履歴に残して処理を終えるので、Cloudflare の Workflows の画面では完了（Complete）になる。エラー（Errored）になるのは、時間切れなどで途中で切れたか、設定の間違いなどで動かせなかったとき。

- Worker の「Logs」で `event` が `run.finished`、`status` が `failed` の行を探す。項目の意味は [README の「ログ」](../README.ja.md#ログ)
- Workflows の instance の id は、ログの `jobId` / `runId`、画面の URL（`/#/runs/<id>`）と同じ。instance の `run` ステップ（ステップごとに残すときは `record`）の戻り値にも、`succeeded` か `failed`、定義が無ければ `missing-definition`、受けたあとのデプロイで定義が変わっていれば `version-mismatch` が出る
- `version-mismatch` にせず、いつも今の定義で動かすなら、`wrangler.jsonc` に `"vars": { "RUN_OTHER_VERSION": "true" }` を足す（管理画面で「Text」として足すと、次のデプロイで消える）
- Slack で知らせたいワークフローには `onError` を書く。途中で切れたときは `onError` が動かないので、`run.interrupted` のログか履歴で見る

## 途中から再開する（試験的）

`wrangler.jsonc` の `vars` に `"DURABLE_STEPS": "true"` を足すと、ステップごとに結果を残して動かす。Workers が落ちても、済んだ HTTP や LLM は呼び直さず、`wait` は残りの時間だけ待って続ける。

- 効くのは、`loop`・`workflow`・`onError` の無いワークフローだけ。ほかは今までどおり動く
- `approval` のあるワークフローは、この設定によらず、いつもこの動かし方になる
- 書き込みを送ったまま結果が分からなくなるか、外を呼んでいる途中で落ちたら、呼び直さず「済んだか不明」（`unknown-outcome`）の失敗で止まる。相手側を確かめ、済んでいなければイベントを起こし直す
- 実行の途中で `WF_*` などの秘密を入れ替えない（前の値が履歴に出ることがある）
- 1 つのステップの結果は 1 MB まで。超えると、そのステップで失敗にする
- **伏せ字にしていない生の値が Cloudflare に残る**。Workflows の画面で step の出力として見える（保持は無料プランで終わってから 3 日）。HTTP の応答に秘密が入るワークフローでは使わない
- 使う step の数が増える（1 回の実行で、残すステップの数 + 4。`approval` は 1 つで 3 と数える）。無料プランは 1 日 3,000 step まで
- この機能が無い版の tasuki に戻すときは、待っている instance が無いことを確かめる

仕組みと決めごとは[設計書](design/durable-steps.ja.md)。

## 制限

- 定期実行には `timezone` を書く（Workers の時刻は UTC なので、無ければデプロイを止める）。cron に秒は書けない（毎分しか起きないため）
- 1 回の実行は 6 時間まで（ステップごとに残すときは、1 ステップが 6 時間まで）。途中で切れたら動かし直さず、履歴に失敗として残る（`onError` は動かない）。Cloudflare の画面で instance を「Restart」しても動かないので、もう一度動かすには新しいイベントを起こす
- 動かし始めた印を D1 に 40 日残す。書けなければ動かさず、履歴に失敗として残す（D1 全体が使えないときは `run.interrupted` のログだけ）
- 同じイベントや同じ予定の実行は、Workflows の instance を 1 つしか作らない。それを忘れたあと（無料プランは終わってから 3 日）に同じイベントが届いても、上の印があるあいだは動かさない（前の結果は残り、`run.interrupted` のログが出る）
- ほかの bot の投稿での起動の上限（1 分 5 回）は、Cloudflare の拠点ごとに数えるおおよその値になる
- `LLM_MAX_CONCURRENCY` は 1 回の実行の中だけで効く（実行ごとに別々に動くため）。全体で抑えるなら、`wrangler.jsonc` の `vars` に `"LLM_SHARED_CONCURRENCY": "2"` や `"LLM_DAILY_BUDGET_USD": "5"` を足す。記録は同じ D1 に作るので、ほかの設定は要らない（[LLM の上限](../README.ja.md#llm-の上限)）
- 結果が大きすぎて D1 の 1 行（2 MB）に収まらない実行は、入力と出力を落として成否だけを残す
- 無料プランは 1 回の CPU 時間が 10 ms まで、外への通信は 1 回の起動で 50 件までなので、足りずに失敗するなら有料プランにする

## うまくいかないとき

| 起きること                                     | 見るところ                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| ビルドが `Fetching repository failed` で止まる | リポジトリが空でないか。GitHub 側で、Cloudflare にこのリポジトリへのアクセスを許可しているか                                                      |
| Request URL が Verified にならない             | `/slack/events` に署名なしで POST する。503 なら secret が Worker に届いていない。401 なら届いているので、Signing Secret の値を見直す             |
| 入れた secret が届かない                       | ビルド用の変数の欄に入れていないか（動いている Worker には渡らない）。種類が「Text」になっていないか（次のデプロイで消える）                      |
| 画面が 503                                     | `ACCESS_TEAM_DOMAIN` か `ACCESS_AUD` が無いか読めない。または、チーム名の違いや一時的な障害で Access の鍵を取れない（理由は Worker のログに出る） |
| ログインしたのに画面が 403                     | `ACCESS_AUD` などの値が違うか、Access がこの URL を守っていない                                                                                   |
