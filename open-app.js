// 「アプリで読む」バー（案A：下に固定）
// iPhoneで、リンクから開いた記事だけページ（/app/ の solo）か、Instagram の中のブラウザで開いたときに、画面の下に出す。
// 今：「入手」→ App Store へ。
// ★ APP_LINK：新しいアプリ（tabistock:// に対応した版）が App Store で公開されたら true にする。
//   true にすると「開く」→ tabistock://open?u=/app/#a-記事ID でアプリの同じ記事へ（アプリが無ければ少し待って App Store へ）。
// × を押したら 7 日間は出さない。確認用：URL に appbar=1 を付けるとどこでも出る。
(function () {
  const APP_LINK = false;
  const APP_STORE_URL = "https://apps.apple.com/jp/app/tabistock/id6837313458";
  const OFF_KEY = "ts_appbar_off";
  const OFF_DAYS = 7;

  const q = new URLSearchParams(location.search);
  const force = q.get("appbar") === "1";
  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/.test(ua);
  const inInstagram = /Instagram/i.test(ua);
  // iPhoneアプリの中では出さない
  const C = window.Capacitor;
  if (C && ((C.isNativePlatform && C.isNativePlatform()) || C.platform === "ios")) return;
  const inApp = location.pathname.indexOf("/app") === 0;   // ウェブ版のアプリ画面（/app/）
  const solo = inApp && document.documentElement.classList.contains("solo");   // リンクから開いた記事だけページ
  if (!force && !(isIOS && (inInstagram || solo))) return;

  try {
    const off = Number(localStorage.getItem(OFF_KEY) || 0);
    if (!force && off && Date.now() - off < OFF_DAYS * 864e5) return;
  } catch (e) {}

  // 今のページ → アプリの中のページ
  function appPath() {
    if (inApp) return "/app/" + (location.hash || "");
    const id = q.get("id");
    if (/\/articles\/view\.html$/.test(location.pathname) && id) return "/app/#a-" + id;
    const uid = q.get("uid");
    if (/\/user\.html$/.test(location.pathname) && uid) return "/app/#u-" + uid;
    return "/app/";
  }

  const css = `
.ts-appbar,.ts-appbar *{box-sizing:border-box}
.ts-appbar{position:fixed;left:0;right:0;bottom:0;z-index:9999;display:flex;align-items:center;gap:12px;
  padding:12px 14px calc(14px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #e6e2d8;
  box-shadow:0 -6px 20px rgba(0,0,0,.06);font-family:inherit;color:#1b2330;
  transform:translateY(0);transition:transform .4s cubic-bezier(.2,.7,.2,1)}
.ts-appbar.out{transform:translateY(110%)}
.ts-appbar .ic{width:44px;height:44px;flex:none;border:1px solid #e6e2d8;border-radius:10px;background:#fff;
  display:flex;align-items:center;justify-content:center;overflow:hidden}
.ts-appbar .ic img{width:30px;height:30px;object-fit:contain}
.ts-appbar .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.ts-appbar .t1{font-size:14px;font-weight:700}
.ts-appbar .t2{font-size:12px;color:#5f5b54}
.ts-appbar .go{height:44px;padding:0 18px;display:flex;align-items:center;background:#1f6f5b;color:#fff;
  font-size:14px;font-weight:700;border:0;border-radius:4px;cursor:pointer}
.ts-appbar .x{width:32px;height:44px;border:0;background:none;padding:0;display:flex;align-items:center;justify-content:center;cursor:pointer}
@media (prefers-reduced-motion: reduce){.ts-appbar{transition:none}}`;

  function show() {
    const st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);

    const bar = document.createElement("div");
    bar.className = "ts-appbar out";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "アプリで読む");
    bar.innerHTML =
      '<div class="ic"><img src="/images/app-logo.png" alt=""></div>' +
      '<div class="tx"><div class="t1">Tabistockアプリで読む</div><div class="t2">投稿・旅の保存もアプリで</div></div>' +
      '<button class="go" type="button">' + (APP_LINK ? "開く" : "入手") + '</button>' +
      '<button class="x" type="button" aria-label="閉じる"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a857c" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
    document.body.appendChild(bar);

    // バーで記事の最後（フッター）や、/app/ の下のボタン（いいね・保存など）が隠れないように
    let closed = false;
    const pad = () => {
      const on = !bar.classList.contains("out");
      // /app/：高さは測らずに決まった値でずらす（Instagramの中のブラウザでは測った高さがおかしくなることがあるため）
      if (inApp) document.documentElement.classList.toggle("tsab-on", on);
      else document.body.style.paddingBottom = on ? bar.offsetHeight + "px" : "";
    };
    // /app/ では、記事・プロフィールを開いている間だけ出す（ホームでは下のタブと重なるため）
    const sync = () => {
      if (closed) return;
      const on = !inApp || /^#(a|u)-/.test(location.hash);
      bar.classList.toggle("out", !on);
      pad();
    };
    if (inApp) {
      const st2 = document.createElement("style");
      st2.textContent = "html.tsab-on #app .act,html.tsab-on #app .pfoot{bottom:calc(71px + env(safe-area-inset-bottom, 0px))!important}";
      document.head.appendChild(st2);
      window.addEventListener("hashchange", sync);
    }
    requestAnimationFrame(sync);
    window.addEventListener("resize", pad);

    bar.querySelector(".go").addEventListener("click", () => {
      if (!APP_LINK) { location.href = APP_STORE_URL; return; }
      const link = "tabistock://open?u=" + encodeURIComponent(appPath());
      let left = false;
      const onHide = () => { if (document.hidden) left = true; };
      document.addEventListener("visibilitychange", onHide);
      window.addEventListener("pagehide", onHide);
      location.href = link;
      // アプリが開かなかった（画面がそのまま）→ App Store へ
      setTimeout(() => {
        document.removeEventListener("visibilitychange", onHide);
        if (!left && !document.hidden) location.href = APP_STORE_URL;
      }, 1600);
    });

    bar.querySelector(".x").addEventListener("click", () => {
      try { localStorage.setItem(OFF_KEY, String(Date.now())); } catch (e) {}
      closed = true;
      bar.classList.add("out");
      pad();
      setTimeout(() => bar.remove(), 450);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
  else show();
})();
