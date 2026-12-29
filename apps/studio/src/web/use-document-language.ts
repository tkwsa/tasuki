import { useEffect } from "react";
import type { StudioState } from "./api-client.ts";

/** ページの言語（html の lang）を画面の言語に合わせる */
export function useDocumentLanguage(locale: StudioState["locale"] | undefined): void {
  useEffect(
    function setDocumentLanguage() {
      if (locale !== undefined) {
        document.documentElement.lang = locale;
      }
    },
    [locale],
  );
}
