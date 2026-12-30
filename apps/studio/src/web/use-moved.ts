import { useCallback, useRef } from "react";

/** 利用者がグラフの表示範囲を動かしたかを覚える。key が変わったら（別のワークフローを開いたら）忘れる */
export function useMoved(key: string) {
  const moved = useRef(false);
  const lastKey = useRef(key);
  if (lastKey.current !== key) {
    lastKey.current = key;
    moved.current = false;
  }
  /** event が null なら、プログラムで動かした分なので数えない */
  const markMoved = useCallback(function markMoved(event?: MouseEvent | TouchEvent | null) {
    if (event !== null) {
      moved.current = true;
    }
  }, []);
  return { moved, markMoved };
}
