import { useCallback, useSyncExternalStore } from "react";

/** メディアクエリに合うか。画面の大きさや向きが変わると描き直す */
export function useMedia(media: string): boolean {
  const subscribe = useCallback(
    function subscribe(notify: () => void) {
      const query = window.matchMedia(media);
      query.addEventListener("change", notify);
      return function unsubscribe() {
        query.removeEventListener("change", notify);
      };
    },
    [media],
  );
  return useSyncExternalStore(subscribe, function read() {
    return window.matchMedia(media).matches;
  });
}
