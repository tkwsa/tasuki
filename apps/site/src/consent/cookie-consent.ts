// Cookie 同意の状態を localStorage に持つ。localStorage はサブドメインごとに別なので、
// tkwsa.dev で選んだ内容は引き継がれず、このサイトで改めて選んでもらう
export type CookieConsent = "granted" | "denied";

const STORAGE_KEY = "cookie-consent";

/** 未選択なら null。localStorage が使えない環境（ストレージ無効化など）も未選択扱い */
export function getCookieConsent(): CookieConsent | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

export function saveCookieConsent(consent: CookieConsent): void {
  try {
    localStorage.setItem(STORAGE_KEY, consent);
  } catch {
    // 保存できなくても、このページ内では選択を反映する
  }
}
