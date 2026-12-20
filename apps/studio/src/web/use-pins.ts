import type { JsonValue } from "@tasuki/core/workflow/schema.ts";
import { useState } from "react";
import { loadPins, type Pins, savePins } from "./debug/pins.ts";

/** ステップ id ごとの固定した出力。変えるたびにブラウザに保存する */
export function usePins(workflowId: string | null) {
  const [pins, setPins] = useState<Pins>(function load() {
    return loadPins(workflowId);
  });

  function update(next: Pins): void {
    setPins(next);
    savePins(workflowId, next);
  }

  return {
    pins,
    /** value が undefined なら固定を外す */
    pin(id: string, value: JsonValue | undefined) {
      const { [id]: _old, ...rest } = pins;
      update(value === undefined ? rest : { ...rest, [id]: value });
    },
  };
}

export type PinState = ReturnType<typeof usePins>;
