import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useCallback, useEffect, useState } from "react";
import type { StudioApi } from "./api-client.ts";

/** そのワークフローの直近の実行。新しいワークフロー（id が null）では空のまま、読めなければ null */
export function useRuns(api: StudioApi, id: string | null) {
  const [runs, setRuns] = useState<RunResult[] | null>([]);
  const refresh = useCallback(
    async function refresh(): Promise<void> {
      if (id !== null) {
        const result = await api.runs(id);
        setRuns(result.ok ? result.value : null);
      }
    },
    [api, id],
  );
  useEffect(
    function loadRuns() {
      void refresh();
    },
    [refresh],
  );
  return { runs, refresh };
}
