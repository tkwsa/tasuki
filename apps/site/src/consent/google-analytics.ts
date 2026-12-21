// GA4 の読み込みと停止。Cookie 同意が granted のときだけ gtag.js を読み込む

/** tkwsa.dev と同じプロパティ・ストリームに送り、GA4 上はホスト名で分けて見る。測定 ID は公開される値 */
const GA_MEASUREMENT_ID = "G-Z2KWWVJ1X6";

/** 本番のホスト。ここで開いたときだけ計測する（手元や Preview では同意バナーも出さない） */
const SITE_HOST = "tasuki.tkwsa.dev";

type GtagCommand =
  | ["js", Date]
  | ["config", string, { allow_google_signals: boolean; allow_ad_personalization_signals: boolean }]
  | ["consent", "default" | "update", { analytics_storage: "granted" | "denied" }];

declare global {
  interface Window {
    dataLayer: IArguments[];
  }
}

const GA_COOKIE_PATTERN = /^_ga(_.+)?$/;
const DISABLE_FLAG = `ga-disable-${GA_MEASUREMENT_ID}`;

let loaded = false;

export function isAnalyticsEnabled(): boolean {
  return location.hostname === SITE_HOST;
}

// gtag.js は配列ではなく arguments オブジェクトの push を前提にしているので、公式スニペットどおりに書く
function gtag(..._command: GtagCommand): void {
  // biome-ignore lint/complexity/noArguments: gtag.js が arguments オブジェクトを要求する
  window.dataLayer.push(arguments);
}

export function loadGoogleAnalytics(): void {
  // 一度止めたあとに再同意された場合に備えて、停止フラグを外す
  Reflect.set(window, DISABLE_FLAG, false);
  if (loaded) {
    gtag("consent", "update", { analytics_storage: "granted" });
    return;
  }
  loaded = true;

  window.dataLayer = window.dataLayer || [];
  // ここに来るのは同意済みのときだけ。撤回時の update と対になるよう default を明示する
  gtag("consent", "default", { analytics_storage: "granted" });
  gtag("js", new Date());
  // プラポリで「広告機能は使わない」と書いているので、管理画面の設定に関わらずコード側で止める
  gtag("config", GA_MEASUREMENT_ID, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
  document.head.append(script);
}

/** ドメイン指定なしと、ホスト名の各親ドメイン（a.b.example → .a.b.example, .b.example, .example） */
function cookieDomainCandidates(hostname: string): (string | null)[] {
  const labels = hostname.split(".");
  return [
    null,
    ...labels.map(function (_, i) {
      return `.${labels.slice(i).join(".")}`;
    }),
  ];
}

/** Decline が押されたら以降の送信を止め、GA の Cookie（_ga, _ga_*）を消す */
export function stopGoogleAnalytics(): void {
  Reflect.set(window, DISABLE_FLAG, true);
  // 読み込み済みの gtag.js が Cookie を書き直さないよう、同意状態も denied にする
  if (loaded) {
    gtag("consent", "update", { analytics_storage: "denied" });
  }

  const expired = "expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  const names = document.cookie
    .split(";")
    .map(function (cookie) {
      return cookie.split("=")[0]?.trim() ?? "";
    })
    .filter(function (name) {
      return GA_COOKIE_PATTERN.test(name);
    });
  // GA（cookie_domain: auto）がどのドメインに置いたかは分からないので、候補すべてで消す
  const domains = cookieDomainCandidates(location.hostname);
  for (const name of names) {
    for (const domain of domains) {
      // Cookie Store API は古い Safari / Firefox で使えないため document.cookie で消す
      // biome-ignore lint/suspicious/noDocumentCookie: 互換性のため
      document.cookie = `${name}=; ${expired}${domain ? `; domain=${domain}` : ""}`;
    }
  }
}
