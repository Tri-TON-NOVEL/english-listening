// 教科書・問題集の画面の枠（上の段・設定・同期）。形と置き場所は、単語の画面（index.html）とそろえる
"use strict";
import { BOOK_NAME } from "./book.js";
import { authorize, CLIENT_KEY, hasToken } from "./drive.js";
import { syncBooks, unsentBooks } from "./books-sync.js";
import { setupData } from "./data-panel.js";
import { setupPhrases } from "./phrases.js";
import { setupBack, leaveByList } from "./back.js";
import { speechSettings, saveSpeech, englishVoices, speak, hush } from "./speech.js";
import { $, esc, APP_VERSION, setPicker, setupTabs, showTab, wantsData, registerApp } from "./ui.js";

document.body.insertAdjacentHTML("afterbegin", `
<div class="head">
  <header class="top">
    <select id="book" class="book-select" aria-label="本の選択"></select>
    <nav class="tabs" id="tabs" aria-label="画面"></nav>
    <button class="icon" id="open-settings" aria-label="設定">設定</button>
  </header>
  <section class="subbar">
    <span class="range-summary" id="range-summary"></span>
    <button class="icon" id="open-phrases" title="記憶したフレーズの一覧">記憶</button>
    <button class="icon sync" id="sync">同期する</button>
  </section>
</div>`);
document.body.insertAdjacentHTML("beforeend", `
<dialog id="settings-dialog" class="dlg"><form method="dialog">
  <div class="dlg-head">
    <div class="dlg-title"><h2>設定</h2><button value="ok" class="primary dlg-close">閉じる</button></div>
    <div class="seg dlg-tabs three" role="tablist"><button type="button" data-tab="play">再生</button><button type="button" data-tab="data">データ</button><button type="button" data-tab="other">その他</button></div>
  </div>
  <section data-panel="play">
    <fieldset><legend>英語の読み上げ（「聞く」）</legend>
      <label>英語の速さ <output id="s-en-rate-out"></output><input type="range" id="s-en-rate" min="0.5" max="2" step="0.1"></label>
      <label>英語の声 <select id="s-en-voice"></select></label>
      <div class="row"><button type="button" id="s-en-test" class="btn">試しに聞く</button></div>
      <p class="hint">教科書と問題集の英文は、端末の声で読み上げます。</p>
    </fieldset>
  </section>
  <section data-panel="data"></section>
  <section data-panel="other">
    <fieldset><legend>記録</legend><p class="hint">読んだ履歴・問題の記録・記憶したフレーズは、「同期する」で iPhone・iPad・Windows に共通になります。履歴を見る・消すのは、画面の上の「履歴」からできます。</p></fieldset>
    <fieldset><legend>このアプリ</legend><p class="hint">アプリの版: <b>${APP_VERSION}</b></p></fieldset>
  </section>
</form></dialog>`);

const say = text => { $("range-summary").textContent = text; };
export const setSummary = say;

// ---- 設定 ----
let reloadOnClose = false;
const openDataPanel = setupData({
  version: APP_VERSION, before: hush, describe: () => "", sync: () => syncNow(false),
  loaded: () => { reloadOnClose = true; }, // 取り込んだ中身は、設定を閉じたときに開き直して出す
  dev: () => document.documentElement.dataset.ready ? "開発用サーバーの books-data を使っています（端末には保存していません）。" : ""
});
let lastTab = "play";
export function openSettings(tab = lastTab) {
  const s = speechSettings();
  $("s-en-rate").value = s.rate; $("s-en-rate-out").textContent = s.rate.toFixed(1) + "×";
  $("s-en-voice").replaceChildren(new Option("おまかせ", ""), ...englishVoices().map(v => new Option(`${v.name}（${v.lang}）`, v.name)));
  $("s-en-voice").value = s.voice; if ($("s-en-voice").selectedIndex < 0) $("s-en-voice").value = "";
  openDataPanel(); showTab("settings-dialog", tab);
  if (!$("settings-dialog").open) $("settings-dialog").showModal();
}
$("open-settings").onclick = () => openSettings();
$("settings-dialog").addEventListener("tab", e => { lastTab = e.detail; });
$("settings-dialog").addEventListener("close", () => { if (reloadOnClose) location.reload(); });
$("s-en-rate").oninput = $("s-en-voice").onchange = () => { saveSpeech({ rate: +$("s-en-rate").value, voice: $("s-en-voice").value }); $("s-en-rate-out").textContent = (+$("s-en-rate").value).toFixed(1) + "×"; };
$("s-en-test").onclick = () => speak("Practice makes perfect.");
setupTabs();

// ---- 記録の同期（単語の画面と同じ：許可は「同期する」を押したときだけ。そのあとは、変わるたびに自動） ----
let syncing = false, again = false, timer = null, last = null, error = "";
const clientId = () => localStorage.getItem(CLIENT_KEY) || "";
function renderSync() {
  const b = $("sync"), ok = hasToken(clientId());
  b.textContent = syncing ? "同期中…" : error ? "同期エラー" : ok && last ? "同期済み " + last.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : unsentBooks() ? "同期（未送信）" : "同期する";
  b.classList.toggle("need", !ok && !syncing); b.classList.toggle("err", !!error && !syncing);
  b.title = error || "学習の記録と記憶したフレーズを、iPhone・iPad・Windows で共有します";
}
async function syncNow(interactive) {
  const id = clientId();
  if (!id) { if (interactive) { openSettings("data"); $("d-status").textContent = "記録の同期には、Google の OAuth クライアント ID が必要です。"; $("d-client").focus(); } return; }
  if (!interactive && !hasToken(id)) return renderSync();
  if (syncing) { again = true; return; }
  syncing = true; error = ""; renderSync();
  try { await syncBooks(await authorize(id)); last = new Date(); }
  catch (e) { error = e.message; say("記録の同期：" + e.message); }
  finally { syncing = false; renderSync(); if (again) { again = false; syncNow(false); } }
}
$("sync").onclick = () => syncNow(true);
addEventListener("books-changed", () => { renderSync(); clearTimeout(timer); timer = setTimeout(() => syncNow(false), 3000); });
document.addEventListener("visibilitychange", () => syncNow(false));

// tabs: [[名前, 行き先], …]　place: 「記憶」したときの場所
export function setupShell({ tabs, place, ready }) {
  if (ready) document.documentElement.dataset.ready = "1";
  $("tabs").replaceChildren(...tabs.map(([name, href]) => Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick: () => { if (location.hash === href) dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = href; } })));
  const step = () => document.querySelector(".steps [aria-current]")?.textContent.replace("✓ ", "");
  setPicker(say, leaveByList); setupPhrases(place);
  setupBack(() => ({ hash: location.hash, label: /^#\/./.test(location.hash) ? $("range-summary").textContent + (step() ? `（${step()}）` : "") : "目次" })); renderSync(); registerApp();
  if (!ready) {
    $("view").innerHTML = `<div class="empty"><p>この端末にはまだ「${esc(BOOK_NAME)}」のデータがありません。</p><button type="button" class="primary" data-open-data>データを取り込む</button></div>`;
    $("view").querySelector("[data-open-data]").onclick = () => openSettings("data");
  }
  if (wantsData()) openSettings("data");
}
// いま出している画面のタブに色を付ける（-1: どれでもない）
export function markTab(i) { [...$("tabs").children].forEach((b, k) => b.setAttribute("aria-selected", String(k === i))); }
