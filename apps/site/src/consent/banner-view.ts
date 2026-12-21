// 同意バナーの DOM。文言は tkwsa.dev のバナーにそろえる

const PRIVACY_URL = "https://tkwsa.dev/privacy/";

export type ConsentBanner = {
  banner: HTMLElement;
  accept: HTMLButtonElement;
  decline: HTMLButtonElement;
};

function button(className: string, label: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  return element;
}

/** 隠した状態で作る。出すかどうかは呼ぶ側が同意状態を見て決める */
export function createConsentBanner(): ConsentBanner {
  // 名前の付いた section はランドマーク（region）として読み上げられる
  const banner = document.createElement("section");
  banner.className = "cookie-consent";
  banner.setAttribute("aria-label", "Cookie consent");
  banner.tabIndex = -1;
  banner.hidden = true;

  const message = document.createElement("p");
  const link = document.createElement("a");
  link.href = PRIVACY_URL;
  link.textContent = "Privacy Policy";
  message.append(
    "This site uses Google Analytics cookies to understand how visitors use it. See the ",
    link,
    ".",
  );

  const decline = button("cookie-consent-decline", "Decline");
  const accept = button("cookie-consent-accept", "Accept");
  const actions = document.createElement("div");
  actions.className = "cookie-consent-actions";
  actions.append(decline, accept);

  banner.append(message, actions);
  return { banner, accept, decline };
}
