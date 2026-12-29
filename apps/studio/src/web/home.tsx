import type { RunResult } from "@tasuki/core/workflow/engine.ts";
import { useEffect, useState } from "react";
import type { StudioApi } from "./api-client.ts";
import type { Messages } from "./messages.ts";
import { navigate } from "./route.ts";
import { RunList } from "./run-view.tsx";

type Props = {
  api: StudioApi;
  t: Messages;
  /** 一覧から選ぶよう促す文。null なら出さない */
  hint: string | null;
};

/** 何も開いていないときの画面。直近の実行を並べる */
export function Home({ api, t, hint }: Props) {
  const [runs, setRuns] = useState<RunResult[] | null>([]);
  useEffect(
    function loadRuns() {
      void api.runs().then(function show(result) {
        setRuns(result.ok ? result.value : null);
      });
    },
    [api],
  );
  return (
    <div className="home">
      {hint === null ? null : <p className="empty">{hint}</p>}
      <h2 className="pane-title">{t.recentRuns}</h2>
      <RunList
        t={t}
        runs={runs}
        selected={undefined}
        onSelect={function openRun(run) {
          navigate({ kind: "run", id: run.id });
        }}
      />
    </div>
  );
}
