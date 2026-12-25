// Tabistock Service Worker
// 目的：PWA としてインストール可能にする＋静的ファイルを高速化／簡易オフライン対応。
// 方針（安全第一）：
//   - 同一オリジンの GET だけを扱う。
//   - Firestore など別オリジンのデータの通信は触らない（= キャッシュしない）。
//     常に最新データがネットから取れるようにするため。
//     例外は2つだけ：Firebase のプログラム（gstatic）と、記事の写真（Firebase Storage）。圏外でも開けるように残す。
//   - HTML（ページ遷移）はネット優先＋失敗時キャッシュ（更新を即反映）。
//   - CSS/JS/画像は stale-while-revalidate（まず表示→裏で更新）。

const VERSION = 'tabistock-v548';
const CACHE = VERSION;

// ---- プッシュ通知（FCM）----
// 既存SWに統合する（SWを2つに分けると scope が衝突するため）。
// CDN取得に失敗しても素のキャッシュSWは動くよう try/catch で隔離。
try {
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  firebase.initializeApp({
    apiKey: 'AIzaSyC64CiQzn6RrpLKNv8ZEIWdtJ3vVqrxlsQ',
    authDomain: 'tabistock.firebaseapp.com',
    projectId: 'tabistock',
    storageBucket: 'tabistock.firebasestorage.app',
    messagingSenderId: '1003651778196',
    appId: '1:1003651778196:web:ce29437f495873f1acd681'
  });
  const messaging = firebase.messaging();
  // data-only メッセージを受け取り、ここで通知表示する（二重表示防止）。
  messaging.onBackgroundMessage((payload) => {
    const d = (payload && payload.data) || {};
    self.registration.showNotification(d.title || 'Tabistock', {
      body: d.body || '',
      icon: '/favicon-192x192.png',
      badge: '/favicon-192x192.png',
      data: { url: d.url || '/' }
    });
  });
} catch (e) {
  // プッシュ非対応環境ではスキップ（キャッシュ機能は継続）。
}

// 通知タップ：該当ページを開く（既存タブがあれば再利用）。
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.includes(url) && 'focus' in c) return c.focus();
      }
      return self.clients.openWindow ? self.clients.openWindow(url) : null;
    })
  );
});

// インストール時に最低限の「アプリの骨格」を先読みしておく。
const PRECACHE = [
  '/',
  '/index.html',
  '/flights.html',
  '/flightmap.html',
  '/flight-routes.json',
  '/privacy.html',
  '/terms.html',
  '/support.html',
  '/style.css',
  '/firebase-config.js',
  '/tabistock-render.js',
  '/stay-cost.js',
  '/auth-status.js',
  '/notify.js',
  '/moderation.js',
  '/collab.js',
  '/photo-viewer.js',
  '/trip-card.css',
  '/post-thanks.js',
  '/post-core.js',
  '/push.js',
  '/search.html',
  '/ask.html',
  '/map.html',
  '/post.html',
  '/post-transit.html',
  '/dm.html',
  '/account.html',
  '/favicon-192x192.png',
  '/favicon-512x512.png',
  '/apple-touch-icon.png',
  '/site.webmanifest',
  '/app/',
  '/app/onboard.html',
  '/app/manifest.webmanifest'
];

// ---- オフライン用の、バージョンをまたいで残すキャッシュ ----
//   LIB  = Firebase のプログラム（gstatic。URLにバージョンが入っていて中身が変わらないので、キャッシュ優先）
//   IMG  = 記事の写真（Firebase Storage）。一度見た写真は圏外でも出せる。古いものから消して IMG_MAX 枚まで
//   tabistock-data = 旅の掲示板の記事（app/app.js が保存する）
const LIB = 'tabistock-lib';
const IMG = 'tabistock-img';
const IMG_MAX = 60;
const KEEP = [CACHE, LIB, IMG, 'tabistock-data', 'tabistock-planfiles'];   // planfiles＝旅の計画の添付（圏外でも開けるように残す）
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const FIREBASE_LIBS = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js', 'firebase-storage.js'].map((f) => FB + f);

// キャッシュにあればそれを返し、なければネットから取ってキャッシュに入れる。
function cacheFirst(name, req, max) {
  return caches.open(name).then((cache) =>
    cache.match(req).then((hit) => hit || fetch(req).then((res) => {
      // 別オリジンの画像は中身の見えない応答（opaque）になるが、表示には使えるので入れる。
      if (res && (res.status === 200 || res.type === 'opaque')) {
        cache.put(req, res.clone()).then(() => {
          if (!max) return;
          return cache.keys().then((keys) => Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k))));
        }).catch(() => {});
      }
      return res;
    }))
  );
}

self.addEventListener('install', (event) => {
  // ここでは skipWaiting しない（新SWは「待機」状態にとどめ、
  // ページ側（auth-status.js）から自動で SKIP_WAITING を送って切り替える）。
  event.waitUntil(Promise.all([
    caches.open(CACHE).then((cache) =>
      // 一部が 404 でも全体が失敗しないよう個別に追加。
      Promise.allSettled(PRECACHE.map((url) => cache.add(url)))
    ),
    // Firebase のプログラムも先に入れておく（圏外でもアプリが起動できるように）。すでにあるものは取り直さない。
    caches.open(LIB).then((cache) =>
      Promise.allSettled(FIREBASE_LIBS.map((url) => cache.match(url).then((hit) => hit || cache.add(url))))
    )
  ]));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// ページから「更新」を指示されたら待機中の新SWを有効化する。
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // GET 以外（POST など）は触らない。
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Firebase のプログラム（gstatic）：キャッシュ優先。圏外でもアプリが起動できるようにする。
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    event.respondWith(cacheFirst(LIB, req));
    return;
  }
  // 記事の写真（Firebase Storage）：一度見た写真は、圏外でも出せるように残す。
  if (url.hostname === 'firebasestorage.googleapis.com' && req.destination === 'image') {
    event.respondWith(cacheFirst(IMG, req, IMG_MAX));
    return;
  }

  // そのほかの別オリジン（Firestore の通信 / unpkg / Google Fonts など）は素通り。
  if (url.origin !== self.location.origin) return;

  // ページ遷移（HTML）：ネット優先、失敗時はキャッシュ、最後はトップ。
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || caches.match('/index.html'))
        )
    );
    return;
  }

  // 静的アセット（CSS/JS/画像など）：stale-while-revalidate。
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
