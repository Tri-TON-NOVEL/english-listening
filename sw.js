// Service Worker: アプリ本体（このフォルダのファイル）をオフライン用に保存する。
// ネットにつながっていれば最新を取りに行き、つながらなければ保存したものを使う（ネットワーク優先）。
// ブラウザの HTTP キャッシュ（GitHub Pages は約10分）を使わず、毎回サーバーに確かめるので、push した直後から新しい版になる。
// 書籍データ（単語データ・音声）はここでは扱わない（Drive 連携で端末に保存する）。
// ファイルを変えたら CACHE の番号を上げる（ui.js の APP_VERSION も合わせる）。
const CACHE = "eng-app-v96";
const FILES = ["./", "index.html", "forest.html", "taizen.html", "grammar.html", "writing.html", "idioms.html", "listening.html", "oniq.html", "style.css", "books.css", "ui.js", "shell.js", "forest.js", "taizen.js", "taizen-links.js", "idioms.js", "listening.js", "oniq.js", "drill.js", "figure.js", "reads.js", "original.js", "ai.js", "speech.js", "lookup.js", "phrases.js", "back.js", "books-sync.js", "data-panel.js", "app.js", "player.js", "book.js", "data.js", "text.js", "drive.js", "progress.js", "judge.js", "openai.js", "explain.js", "music.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith("eng-app-") || (k.startsWith("uew-app-") && location.hostname !== "localhost")) && k !== CACHE) // uew-app- は統合前の版（手元では、まだ使っているので残す）
      .map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const scope = new URL("./", self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return; // アプリ本体以外（dist/ や Sounds/）は素通し
  e.respondWith(
    fetch(url.href, { cache: "no-cache" }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
