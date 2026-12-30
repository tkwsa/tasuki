import { useSyncExternalStore } from "react";
import { onMediaChange } from "./media.ts";

const NARROW = "(max-width: 720px)";
const TOUCH = "(pointer: coarse)";
const watchNarrow = onMediaChange(NARROW);
const watchTouch = onMediaChange(TOUCH);

/** スマホのように狭い画面か。ペインを横に並べず、1 つずつ出すのに使う */
export function useNarrow(): boolean {
  return useSyncExternalStore(watchNarrow, function read() {
    return window.matchMedia(NARROW).matches;
  });
}

/** 指で操作する画面か。なぞる操作を、並べ替えではなくグラフを動かすのに使う */
export function useTouch(): boolean {
  return useSyncExternalStore(watchTouch, function read() {
    return window.matchMedia(TOUCH).matches;
  });
}
