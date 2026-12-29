import type { Messages } from "./messages.ts";
import type { GuiEdit } from "./use-gui-edit.ts";

/** 狭い画面で、ステップの設定を閉じてグラフを広く見るボタン */
export function CloseInspector({ t, gui }: { t: Messages; gui: GuiEdit }) {
  return (
    <button
      type="button"
      className="close-inspector"
      onClick={function close() {
        gui.select(null);
      }}
    >
      {t.closeInspector}
    </button>
  );
}
