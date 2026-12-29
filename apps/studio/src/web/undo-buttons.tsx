import type { RefObject } from "react";
import type { EditorCommands } from "./editor-actions.ts";
import type { Messages } from "./messages.ts";

type Props = { t: Messages; commands: RefObject<EditorCommands | null> };

/** エディタの操作を戻す・やり直すボタン */
export function UndoButtons({ t, commands }: Props) {
  return (
    <>
      <button
        type="button"
        title={t.undo}
        aria-label={t.undo}
        onClick={function undo() {
          commands.current?.undo();
        }}
      >
        ↶
      </button>
      <button
        type="button"
        title={t.redo}
        aria-label={t.redo}
        onClick={function redo() {
          commands.current?.redo();
        }}
      >
        ↷
      </button>
    </>
  );
}
