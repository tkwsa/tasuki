import { useState } from "react";

const KEY = "tasuki.testMode";

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== "external";
  } catch {
    return true;
  }
}

/**
 * テスト実行で外部を呼ばない（simulate）か、実際に呼ぶか。既定は呼ばない。選んだほうをブラウザに覚える。
 * externalCalls が false（作り物だけのデモ）なら選ばせず、サーバーの作り物で動かす
 */
export function useTestMode(externalCalls: boolean) {
  const [simulate, setSimulate] = useState(load);
  return {
    selectable: externalCalls,
    simulate: externalCalls && simulate,
    choose(next: boolean): void {
      setSimulate(next);
      try {
        localStorage.setItem(KEY, next ? "simulate" : "external");
      } catch {
        // 保存できなければ、この画面のあいだだけ持つ
      }
    },
  };
}

export type TestMode = ReturnType<typeof useTestMode>;
