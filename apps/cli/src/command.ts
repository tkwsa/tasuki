export type Command =
  | { kind: "run"; watch: boolean }
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "unknown"; input: string };

export const USAGE = `使い方: tasuki <コマンド>

  dev      画面・Slack の受け口・定期実行を動かす。workflows/ の変更を見張り、定期実行を登録し直す
  start    同じものを、見張らずに動かす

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
  return { kind: "unknown", input: args.join(" ") };
}
