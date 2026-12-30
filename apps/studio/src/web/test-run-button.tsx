import type { Messages } from "./messages.ts";

type Props = {
  t: Messages;
  busy: boolean;
  /** テスト実行の途中（保存の途中は含まない） */
  running: boolean;
  /** 定義が読めない。最後に正しかったグラフと食い違うので、動かさない */
  broken: boolean;
  disabled: boolean;
  onRun: () => void;
  onStop: () => void;
};

/** テスト実行のボタン。動いているあいだは止めるボタンになる */
export function TestRunButton({ t, busy, running, broken, disabled, onRun, onStop }: Props) {
  if (running) {
    return (
      <button type="button" className="stop" onClick={onStop}>
        ■ {t.stop}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="primary"
      disabled={busy || broken || disabled}
      title={broken ? t.fixToRun : undefined}
      onClick={onRun}
    >
      ▶ {t.testRun}
    </button>
  );
}
