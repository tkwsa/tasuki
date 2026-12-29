import { useSyncExternalStore } from "react";

const NARROW = "(max-width: 720px)";

function subscribe(notify: () => void): () => void {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", notify);
  return function unsubscribe() {
    query.removeEventListener("change", notify);
  };
}

/** スマホのように狭い画面か。ペインを横に並べず、1 つずつ出すのに使う */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, function read() {
    return window.matchMedia(NARROW).matches;
  });
}
