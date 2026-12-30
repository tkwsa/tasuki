import { useMedia } from "./media.ts";

/** スマホのように狭い画面か。ペインを横に並べず、1 つずつ出すのに使う */
export function useNarrow(): boolean {
  return useMedia("(max-width: 720px)");
}

/** 指で操作する画面か。なぞる操作を、並べ替えではなくグラフを動かすのに使う */
export function useTouch(): boolean {
  return useMedia("(pointer: coarse)");
}
