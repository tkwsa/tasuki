/** メディアクエリの結果が変わったら知らせる（useSyncExternalStore に渡す形） */
export function onMediaChange(media: string): (notify: () => void) => () => void {
  return function subscribe(notify) {
    const query = window.matchMedia(media);
    query.addEventListener("change", notify);
    return function unsubscribe() {
      query.removeEventListener("change", notify);
    };
  };
}
