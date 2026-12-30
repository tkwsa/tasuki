import { useMemo } from "react";
import type { DebugProps } from "./debug-section.tsx";
import { variablesAt } from "./edit/variables.ts";
import { Inspector } from "./inspector.tsx";
import type { Messages } from "./messages.ts";
import { StepOutcome } from "./step-outcome.tsx";
import type { GuiEdit } from "./use-gui-edit.ts";
import type { useWorkspace } from "./use-workspace.ts";

type Props = {
  t: Messages;
  ws: ReturnType<typeof useWorkspace>;
  gui: GuiEdit;
  /** null ならテスト実行の操作を出さない */
  debug: DebugProps | null;
};

/** 選んだステップの設定・引けない値・テストの操作・実行結果 */
export function StepPanel({ t, ws, gui, debug }: Props) {
  const { selected } = gui;
  const { lastValid } = ws.draft;
  const variables = useMemo(
    function listVariables() {
      return selected === null || lastValid === null
        ? []
        : variablesAt(lastValid, selected, ws.run);
    },
    [selected, lastValid, ws.run],
  );
  return (
    <Inspector
      t={t}
      source={ws.draft.source}
      gui={gui}
      variables={variables}
      debug={debug}
      warnings={selected === null ? [] : (ws.warnings.get(selected) ?? [])}
      outcome={
        selected === null || ws.live.running ? null : (
          <StepOutcome t={t} workflow={lastValid} run={ws.shown.onGraph} path={selected} />
        )
      }
    />
  );
}
