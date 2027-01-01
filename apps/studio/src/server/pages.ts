import type { Hono } from "hono";
import type { Locale } from "./routes-deps.ts";
import { studioShell } from "./shell.ts";

/** 画面のファイル（studio.js と studio.css、アイコン）を配る場所 */
export const ASSETS = "/studio";

/** 画面の入口と、以前の URL からの転送。ファイルの配り方は動かす場所で違うので含まない */
export function addStudioPages(app: Hono, locale: Locale = "ja"): void {
  app.get("/", function (c) {
    return c.html(studioShell(locale, ASSETS));
  });
  // 以前の画面の URL（/workflows/hello など）は、Studio の同じ場所へ送る
  app.get("/:kind{workflows|runs}/:id", function (c) {
    return c.redirect(`/#/${c.req.param("kind")}/${encodeURIComponent(c.req.param("id"))}`, 301);
  });
  app.get("/new", function (c) {
    return c.redirect("/#/new", 301);
  });
}
