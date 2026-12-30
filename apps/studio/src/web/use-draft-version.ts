import { definitionVersion } from "@tasuki/core/workflow/version.ts";
import { useEffect, useState } from "react";

/** 編集中の定義の版。needed のときだけ計算し、書き換えた直後は（前の版を返さず）undefined にする */
export function useDraftVersion(source: string, needed: boolean): string | undefined {
  const [computed, setComputed] = useState<{ source: string; version: string } | null>(null);
  useEffect(
    function compute() {
      if (!needed) {
        return;
      }
      let current = true;
      definitionVersion(source).then(
        function keep(version) {
          if (current) {
            setComputed({ source, version });
          }
        },
        function ignore() {
          // https でも localhost でもない場所では、ブラウザがハッシュを計算できない。版は分からないままにする
        },
      );
      return function cancel() {
        current = false;
      };
    },
    [source, needed],
  );
  return computed?.source === source ? computed.version : undefined;
}
