export type Command =
  | { kind: "run"; watch: boolean }
  | { kind: "build-cloudflare" }
  | { kind: "init"; cloudflare: boolean }
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "unknown"; input: string };

export const USAGE = `使い方: tasuki <コマンド>

  init     使うのに要るファイルを置く（すでにあるファイルは上書きしない）。
           --cloudflare を付けると、Cloudflare にデプロイする設定も置く
  dev      画面・Slack の受け口・定期実行を動かす。workflows/ の変更を見張り、定期実行を登録し直す
  start    同じものを、見張らずに動かす
  build-cloudflare
           workflows/ を同梱した Cloudflare Workers の入口（受け口と画面）を
           .tasuki/cloudflare/ に作る

コマンドを実行したフォルダの workflows/ と .env を使う。
`;

/** 引数を読む。余分な引数は、効いたと思わせないよう断る */
export function parseCommand(args: string[]): Command {
  const [name, ...rest] = args;
  if (name === undefined || name === "help" || name === "--help" || name === "-h") {
    return { kind: "help" };
  }
  if (name === "--version" || name === "-v") {
    return { kind: "version" };
  }
  if ((name === "dev" || name === "start") && rest.length === 0) {
    return { kind: "run", watch: name === "dev" };
  }
  if (name === "init" && (rest.length === 0 || (rest.length === 1 && rest[0] === "--cloudflare"))) {
    return { kind: "init", cloudflare: rest.length === 1 };
  }
  if (name === "build-cloudflare" && rest.length === 0) {
    return { kind: "build-cloudflare" };
  }
  return { kind: "unknown", input: args.join(" ") };
}
