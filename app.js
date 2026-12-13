// 画面の組み立てと操作
"use strict";

import { loadData, setData, STORE, dataKey } from "./data.js";
import { Player, defaultSettings, wordJa } from "./player.js";
import { authorize, uploadFromPc, downloadToDevice, deviceState, clearDevice, diagnose, CLIENT_KEY } from "./drive.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---- 保存する状態 ----
export const APP_VERSION = "v10"; // sw.js の CACHE の番号と合わせる
const SKEY = "uew-settings-v1", UKEY = "uew-ui-v1";
const settings = { ...defaultSettings, jaDisplay: "tap", bold: true, ...JSON.parse(localStorage.getItem(SKEY) || "{}") };
const ui = {
  mode: "sentence",
  sentence: { level: "", from: "", to: "", category: "", shuffle: false, seed: 1, index: 0 },
  word: { level: "", from: "", to: "", toeic: false, ps: false, shuffle: false, seed: 1, index: 0 },
  ...JSON.parse(localStorage.getItem(UKEY) || "{}")
};
const saveSettings = () => localStorage.setItem(SKEY, JSON.stringify(settings));
const saveUi = () => localStorage.setItem(UKEY, JSON.stringify(ui));

const player = new Player(settings);
let data = null;
let revealed = false;
let step = null;

// ---- 並びを作る ----
function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function shuffle(arr, seed) {
  const r = rng(seed), a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// この端末に音声があるレベル（開発用サーバーで動かしているときは全部）
function availableLevels() {
  if (data?.dev) return null;
  const st = deviceState();
  if (!st?.packs) return new Set();
  return new Set(Object.values(st.packs).filter(p => p.kind === "en").map(p => p.level));
}
let levelsOnDevice = null;
function inRange(no, f) {
  if (levelsOnDevice && !levelsOnDevice.has(Math.ceil(no / 1000))) return false;
  if (f.level && Math.ceil(no / 1000) !== +f.level) return false;
  if (f.from && no < +f.from) return false;
  if (f.to && no > +f.to) return false;
  return true;
}
function buildItems() {
  const f = ui[ui.mode];
  let items;
  if (ui.mode === "sentence") {
    items = data.sentences.filter(s => inRange(s.from, f) && (!f.category || s.category === f.category))
      .map(s => ({ kind: "sentence", s }));
  } else {
    items = data.words.filter(w => inRange(w.no, f) &&
      (!f.toeic || w.flags.some(x => /TOEIC/.test(x))) && (!f.ps || /^PS/.test(w.group || "")))
      .map(w => ({ kind: "word", w }));
  }
  return f.shuffle ? shuffle(items, f.seed) : items;
}
function reload(keepIndex = true) {
  levelsOnDevice = availableLevels();
  const items = buildItems();
  player.setItems(items, keepIndex ? ui[ui.mode].index : 0);
  renderSummary();
}

// ---- 表示 ----
function boldWords(s) {
  let html = esc(s.en);
  if (!settings.bold) return html;
  for (const no of s.words) {
    const w = data.wordByNo.get(no); if (!w) continue;
    const base = w.word.toLowerCase();
    const stem = base.length > 4 ? base.replace(/(e|y)$/, "") : base;
    const re = new RegExp("\\b(" + stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[a-z]*)\\b", "i");
    html = html.replace(re, "<b>$1</b>");
  }
  return html;
}
const posTag = p => p ? `<span class="pos">${esc(p)}</span>` : "";
const jaClass = () => settings.jaDisplay === "tap" && !revealed ? "ja hidden" : "ja";

function renderSentence(s) {
  const words = s.words.map(no => data.wordByNo.get(no)).filter(Boolean);
  const showJa = settings.jaDisplay !== "hide";
  const phrases = (s.phrases || []).map(p => `<div><span class="p-en">${esc(p.en)}</span> <span class="p-ja">${esc(p.ja)}</span></div>`).join("");
  return `
    <div class="${step === "en" ? "playing-en" : ""}">
      <div class="meta"><span>${esc(s.id)}</span><span>Lv.${Math.ceil(s.from / 1000)}</span><span>${esc(s.category)}</span></div>
      <p class="en">${boldWords(s)}</p>
      ${showJa ? `<p class="${jaClass()}" id="ja"><span>${esc(s.ja)}</span></p>` : ""}
    </div>
    ${showJa && (revealed || settings.jaDisplay === "always") ? `
    <div class="sub">
      <h3>この例文の単語</h3>
      <ul class="words-in">${words.map(w => `
        <li><span class="w">${esc(w.word)}</span><span>${esc(wordJa(w, "first"))}</span>
        <button data-play-word="${w.no}" aria-label="${esc(w.word)} を再生">🔊</button></li>`).join("")}
      </ul>
      ${phrases ? `<h3>使える★フレーズ</h3>${phrases}` : ""}
    </div>` : ""}`;
}

function renderWord(w) {
  const showJa = settings.jaDisplay !== "hide";
  const open = showJa && (revealed || settings.jaDisplay === "always");
  const flags = [...w.flags, w.countable].filter(Boolean).map(f => `<span class="flag">${esc(f)}</span>`).join("");
  const phrases = w.phrases.map(p => `<div><span class="p-en">${esc(p.en)}</span> <span class="p-ja">${esc(p.ja)}</span></div>`).join("");
  const ex = [w.example, ...(w.examples || [])].filter(e => e?.en).map(e => `<div><span class="p-en">${esc(e.en)}</span> <span class="p-ja">${esc(e.ja)}</span></div>`).join("");
  const sent = /^PS/.test(w.group || "") ? data.sentenceById.get(w.group) : null;
  return `
    <div class="${step === "en" ? "playing-en" : ""}">
      <div class="meta"><span>${String(w.no).padStart(5, "0")}</span><span>Lv.${w.level}</span><span>${esc(w.group || "")}</span>${w.category ? `<span>${esc(w.category)}</span>` : ""}</div>
      <p class="word">${esc(w.word)}</p>
      <div class="ipa">${w.ipa ? "[" + esc(w.ipa) + "]" : ""}${w.variant ? " (" + esc(w.variant) + ")" : ""}</div>
    </div>
    ${showJa ? `<div class="${jaClass()}" id="ja"><ul class="senses">${w.senses.map(s => `<li>${posTag(s.pos)}${esc(s.text)}</li>`).join("")}</ul></div>` : ""}
    ${open ? `
      ${flags ? `<div class="flags">${flags}</div>` : ""}
      <div class="sub">
        ${w.forms ? `<div>活用: ${esc(w.forms)}</div>` : ""}
        ${w.patterns ? `<div>文型: ${esc(w.patterns)}</div>` : ""}
        ${phrases ? `<h3>頻出表現</h3>${phrases}` : ""}
        ${ex ? `<h3>フレーズ例</h3>${ex}` : ""}
        ${w.toeic?.en ? `<h3>TOEIC</h3><div><span class="p-en">${esc(w.toeic.en)}</span><br><span class="p-ja">${esc(w.toeic.ja)}</span></div>` : ""}
        ${sent ? `<h3>例文 ${esc(sent.id)}</h3><div><span class="p-en">${boldWords(sent)}</span><br><span class="p-ja">${esc(sent.ja)}</span></div>` : ""}
      </div>` : ""}`;
}

function renderCard() {
  const item = player.current;
  const card = $("card");
  if (!data || (levelsOnDevice && !levelsOnDevice.size)) {
    card.innerHTML = `<div class="empty"><p>この端末にはまだ単語データがありません。<br>Google Drive から取り込んでください。</p>
      <button class="primary" data-open-data>データを取り込む</button></div>`;
    renderPosition(); return;
  }
  if (!item) { card.innerHTML = `<p class="empty">この範囲には項目がありません。「範囲」を変えてください。</p>`; renderPosition(); return; }
  card.innerHTML = item.kind === "sentence" ? renderSentence(item.s) : renderWord(item.w);
  renderPosition();
  updateMediaSession(item);
}

function renderPosition() {
  const n = player.items.length;
  $("pos-slider").max = Math.max(0, n - 1);
  $("pos-slider").value = player.index;
  $("pos-label").textContent = n ? `${player.index + 1} / ${n}` : "0 / 0";
}

function renderSummary() {
  const f = ui[ui.mode];
  const parts = [];
  parts.push(f.level ? "レベル" + f.level : "全レベル");
  if (f.from || f.to) parts.push(`${f.from || 1}〜${f.to || 12000}`);
  if (ui.mode === "sentence" && f.category) parts.push(f.category);
  if (ui.mode === "word" && f.toeic) parts.push("TOEIC頻出");
  if (ui.mode === "word" && f.ps) parts.push("例文の単語");
  if (f.shuffle) parts.push("シャッフル");
  $("range-summary").textContent = parts.join(" ・ ") + ` （${player.items.length}件）`;
  $("r-count").textContent = `${player.items.length}件`;
}

function renderControls() {
  $("play").textContent = player.playing ? "⏸" : "▶";
  $("play").setAttribute("aria-label", player.playing ? "一時停止" : "再生");
  for (const b of $("read-mode").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === settings.readMode));
  $("en-rate").value = settings.enRate;
  $("en-rate-out").textContent = settings.enRate.toFixed(1) + "×";
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", String(b.dataset.mode === ui.mode));
  document.body.dataset.mode = ui.mode;
}

// ---- ロック画面・イヤホンの操作 ----
function updateMediaSession(item) {
  if (!("mediaSession" in navigator)) return;
  const title = item.kind === "sentence" ? item.s.en : item.w.word;
  const artist = item.kind === "sentence" ? item.s.id : "Lv." + item.w.level + " " + String(item.w.no).padStart(5, "0");
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: "究極の英単語" });
}
if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler("play", () => player.play());
  navigator.mediaSession.setActionHandler("pause", () => player.pause());
  navigator.mediaSession.setActionHandler("nexttrack", () => player.go(1));
  navigator.mediaSession.setActionHandler("previoustrack", () => player.go(-1));
}

// ---- イベント ----
player.addEventListener("card", () => {
  revealed = false;
  ui[ui.mode].index = player.index; saveUi();
  renderCard();
});
player.addEventListener("state", () => {
  renderControls();
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = player.playing ? "playing" : "paused";
});
player.addEventListener("step", e => {
  step = e.detail;
  if (step === "ja" && settings.jaDisplay === "tap") revealed = true; // 日本語を読み上げたら表示する
  renderCard();
  $("status").textContent = step === "en" ? "英語" : step === "ja" ? "日本語" : "";
});
player.addEventListener("status", e => { $("status").textContent = e.detail; });
player.addEventListener("error", e => { $("status").textContent = e.detail; });

$("play").onclick = () => player.toggle();
$("prev").onclick = () => player.go(-1);
$("next").onclick = () => player.go(1);
$("pos-slider").oninput = e => player.jump(+e.target.value);
$("en-rate").oninput = e => { settings.enRate = +e.target.value; saveSettings(); renderControls(); syncSettingsForm(); };
$("en-rate").onchange = () => player.settingsChanged();
$("read-mode").onclick = e => { const v = e.target.dataset?.v; if (v && v !== settings.readMode) { settings.readMode = v; saveSettings(); renderControls(); player.settingsChanged(); } };
for (const b of document.querySelectorAll(".tabs button")) {
  b.onclick = () => { if (ui.mode === b.dataset.mode) return; player.stop(); ui.mode = b.dataset.mode; saveUi(); renderControls(); reload(); };
}
$("card").addEventListener("click", e => {
  if (e.target.closest("[data-open-data]")) { openData(); return; }
  const pw = e.target.closest("[data-play-word]");
  if (pw) { const w = data.wordByNo.get(+pw.dataset.playWord); if (w) player.playOnce({ kind: "word", w }, "en"); return; }
  if (e.target.closest("#ja") && !revealed) { revealed = true; renderCard(); }
});
document.addEventListener("keydown", e => {
  if (e.target.closest("input, select, textarea, dialog")) return;
  if (e.key === " ") { e.preventDefault(); player.toggle(); }
  else if (e.key === "ArrowRight") player.go(1);
  else if (e.key === "ArrowLeft") player.go(-1);
  else if (e.key === "ArrowDown" || e.key === "Enter") { revealed = true; renderCard(); }
});
// スワイプで前後
let touchX = null;
$("card").addEventListener("touchstart", e => { touchX = e.touches[0].clientX; }, { passive: true });
$("card").addEventListener("touchend", e => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX; touchX = null;
  if (Math.abs(dx) > 60) player.go(dx < 0 ? 1 : -1);
});

// ---- 範囲ダイアログ ----
function syncRangeForm() {
  const f = ui[ui.mode];
  $("r-level").value = f.level; $("r-from").value = f.from; $("r-to").value = f.to;
  $("r-category").value = f.category || ""; $("r-toeic").checked = !!f.toeic; $("r-ps").checked = !!f.ps; $("r-shuffle").checked = !!f.shuffle;
}
$("open-range").onclick = () => { syncRangeForm(); $("range-dialog").showModal(); };
for (const id of ["r-level", "r-from", "r-to", "r-category", "r-toeic", "r-ps", "r-shuffle"]) {
  $(id).addEventListener("change", () => {
    const f = ui[ui.mode];
    f.level = $("r-level").value; f.from = $("r-from").value; f.to = $("r-to").value;
    if (ui.mode === "sentence") f.category = $("r-category").value;
    else { f.toeic = $("r-toeic").checked; f.ps = $("r-ps").checked; }
    if (f.shuffle !== $("r-shuffle").checked) { f.shuffle = $("r-shuffle").checked; f.seed = Date.now() % 1e9; }
    f.index = 0; saveUi(); reload(false);
  });
}

// ---- 設定ダイアログ ----
function syncSettingsForm() {
  $("s-en-rate").value = settings.enRate; $("s-en-rate-out").textContent = settings.enRate.toFixed(1) + "×";
  $("s-ja-rate").value = settings.jaRate; $("s-ja-rate-out").textContent = settings.jaRate.toFixed(1) + "×";
  $("s-gap").value = settings.gapEnJa; $("s-interval").value = settings.interval; $("s-repeat").value = settings.repeat;
  $("s-continuous").checked = settings.continuous; $("s-loop").checked = settings.loop;
  $("s-take").value = String(settings.sentenceTake); $("s-ja-scope").value = settings.wordJaScope;
  $("s-ja-display").value = settings.jaDisplay; $("s-bold").checked = settings.bold;
}
$("open-settings").onclick = () => { syncSettingsForm(); $("settings-dialog").showModal(); };
const num = (v, lo, hi, d) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
$("settings-dialog").addEventListener("input", () => {
  settings.enRate = +$("s-en-rate").value; settings.jaRate = +$("s-ja-rate").value;
  settings.gapEnJa = num($("s-gap").value, 0, 60, settings.gapEnJa);
  settings.interval = num($("s-interval").value, 0, 120, settings.interval);
  settings.repeat = Math.round(num($("s-repeat").value, 1, 10, settings.repeat));
  settings.continuous = $("s-continuous").checked; settings.loop = $("s-loop").checked;
  settings.sentenceTake = +$("s-take").value; settings.wordJaScope = $("s-ja-scope").value;
  settings.jaDisplay = $("s-ja-display").value; settings.bold = $("s-bold").checked;
  saveSettings();
  $("s-en-rate-out").textContent = settings.enRate.toFixed(1) + "×";
  $("s-ja-rate-out").textContent = settings.jaRate.toFixed(1) + "×";
  renderControls(); renderCard();
});
// 音声に関わる設定は、入力が確定したら（スライダーを離したら）作り直す
$("settings-dialog").addEventListener("change", e => {
  if (!["s-ja-display", "s-bold"].includes(e.target.id)) player.settingsChanged();
});

// ---- データ（Google Drive）ダイアログ ----
const fmtMB = n => (n / 1048576).toFixed(0) + "MB";
function renderDevice() {
  const st = deviceState();
  if (data?.dev && !st) { $("d-device").textContent = "開発用サーバーの dist / Sounds を使っています（端末には保存していません）。"; return; }
  if (!st) { $("d-device").textContent = "まだ取り込んでいません。"; return; }
  const packs = Object.values(st.packs || {});
  const lv = [...new Set(packs.filter(p => p.kind === "en").map(p => p.level))].sort((a, b) => a - b);
  const size = packs.reduce((a, p) => a + p.size, 0);
  $("d-device").textContent = `取り込み済み: ${lv.length ? "レベル " + lv.join("・") : "音声なし"}（音声 ${fmtMB(size)}）／データ作成 ${st.built ? new Date(st.built).toLocaleString("ja-JP") : "-"}`;
}
function openData() {
  $("d-client").value = localStorage.getItem(CLIENT_KEY) || "";
  $("d-version").textContent = APP_VERSION;
  // フォルダを選べない端末（iPhone / iPad）ではアップロード欄を出さない
  $("d-upload-box").hidden = !("webkitdirectory" in document.createElement("input")) || /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  renderDevice();
  $("data-dialog").showModal();
}
$("open-data").onclick = openData;
$("d-client").addEventListener("change", () => localStorage.setItem(CLIENT_KEY, $("d-client").value.trim()));

let busy = false;
async function runDrive(action) {
  if (busy) return;
  const clientId = $("d-client").value.trim();
  if (!clientId.endsWith(".apps.googleusercontent.com")) { $("d-status").textContent = "Google の OAuth クライアント ID を入力してください。"; $("d-client").focus(); return; }
  localStorage.setItem(CLIENT_KEY, clientId);
  busy = true;
  for (const id of ["d-download", "d-upload", "d-clear"]) $(id).disabled = true;
  const bar = $("d-progress"); bar.hidden = false; bar.value = 0;
  const progress = (text, ratio) => { $("d-status").textContent = text; if (ratio != null) bar.value = ratio; };
  try {
    progress("Google に接続中…");
    const token = await authorize(clientId);
    progress(await action(token, progress), 1);
  } catch (e) {
    $("d-status").textContent = e.message;
    // 接続テストで見られるよう、最後のエラーを覚えておく（直前の進み具合の表示も添える）
    localStorage.setItem("uew-last-error", JSON.stringify({ at: new Date().toLocaleString("ja-JP"), name: e.name, message: e.message, status: e.status || "" }));
  } finally {
    busy = false; bar.hidden = true;
    for (const id of ["d-download", "d-upload", "d-clear"]) $(id).disabled = false;
    renderDevice();
  }
}
$("d-test").onclick = async () => {
  if (busy) return;
  busy = true; $("d-test").disabled = true;
  const out = $("d-diag"); out.hidden = false; out.textContent = ""; $("d-copy").hidden = true;
  const log = line => { out.textContent += line + "\n"; out.scrollTop = out.scrollHeight; };
  const clientId = $("d-client").value.trim();
  if (clientId) localStorage.setItem(CLIENT_KEY, clientId);
  try {
    const last = localStorage.getItem("uew-last-error");
    if (last) { const e = JSON.parse(last); log(`前回のエラー（${e.at}）: ${e.name} ${e.status} ${e.message}`); }
    log(`アプリの版: ${APP_VERSION}`);
    log(`選んだファイル: dist ${$("d-dist").files.length} 件 / Sounds ${$("d-sounds").files.length} 件`);
    await diagnose(clientId, log, [...$("d-dist").files, ...$("d-sounds").files]);
  } catch (e) { log("NG  予期しないエラー：" + e.name + " " + e.message); }
  finally { busy = false; $("d-test").disabled = false; $("d-copy").hidden = false; }
};
$("d-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("d-diag").textContent); $("d-copy").textContent = "コピーしました"; }
  catch { $("d-copy").textContent = "コピーできません（選んでコピーしてください）"; }
  setTimeout(() => { $("d-copy").textContent = "結果をコピー"; }, 2000);
};
$("d-download").onclick = () => runDrive(async (token, progress) => {
  player.stop();
  const v = $("d-levels").value;
  const levels = v ? (([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))(v.split("-").map(Number)) : null;
  const msg = await downloadToDevice(token, progress, levels);
  const r = await (await caches.open(STORE)).match(dataKey);
  data = setData(await r.json());
  setupFilters(); reload();
  return msg;
});
$("d-upload").onclick = () => runDrive((token, progress) =>
  uploadFromPc(token, [...$("d-dist").files], [...$("d-sounds").files], progress));
$("d-clear").onclick = async () => {
  if (!confirm("この端末に保存した単語データと音声を消します。Google Drive のデータは消えません。よろしいですか？")) return;
  player.stop();
  await clearDevice();
  location.reload();
};

function setupFilters() {
  $("r-level").length = 1; $("r-category").length = 1;
  for (let i = 1; i <= 12; i++) $("r-level").insertAdjacentHTML("beforeend", `<option value="${i}">レベル ${i}（${(i - 1) * 1000 + 1}〜${i * 1000}）</option>`);
  for (const c of data.categories) $("r-category").insertAdjacentHTML("beforeend", `<option>${esc(c)}</option>`);
}

// ---- 起動 ----
(async () => {
  renderControls();
  if ("serviceWorker" in navigator) {
    // 新しい sw.js に替わったら、新しいファイルで画面を一度だけ読み直す（すでに制御されていた場合のみ）
    const had = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => r.update()).catch(() => {});
  }
  data = await loadData();
  if (!data) { renderCard(); renderSummary(); return; }
  setupFilters();
  reload();
})();
