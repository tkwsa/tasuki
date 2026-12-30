import { useState } from "react";

/** エディタでカーソルを移す行。同じ行をもう一度選んでも移るよう、選ぶたびに nonce を変える */
export function useLineFocus() {
  const [focus, setFocus] = useState<{ line: number; nonce: number } | null>(null);
  function focusLine(line: number | undefined): void {
    if (line !== undefined) {
      setFocus({ line, nonce: Date.now() });
    }
  }
  return { focus, focusLine };
}
