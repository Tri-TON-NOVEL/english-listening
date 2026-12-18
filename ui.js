// どの本の画面でも使う部品：左上の本のリスト、本の切り替え、設定のタブ
"use strict";
import { BOOK, BOOKS, BOOK_KEY } from "./book.js";

export const APP_VERSION = "v95"; // sw.js の CACHE の番号と合わせる
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// 取り込み・保存の途中か（途中で画面を移らないようにする）
let working = false;
export const isBusy = () => working;
export const setBusy = on => { working = on; };
addEventListener("beforeunload", e => { if (working) e.preventDefault(); });

const OPEN_DATA = "uew-open-data"; // 開き直したあとに、データの画面をもう一度出す印
export const wantsData = () => { const on = !!sessionStorage.getItem(OPEN_DATA); sessionStorage.removeItem(OPEN_DATA); return on; };

// 本を切り替える。hash: 開く場所（#/…）。取り込みの途中なら切り替えずに false
export function goBook(id, { hash = "", openData = false } = {}) {
  if (working) return false;
  const page = new URL(BOOKS[id].page, location.href), here = location.pathname.replace(/\/$/, "/index.html") === page.pathname;
  localStorage.setItem(BOOK_KEY, id);
  if (openData) sessionStorage.setItem(OPEN_DATA, "1");
  if (here && id === BOOK && !openData) { if (location.hash === hash) dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = hash; }
  else if (here) { if (hash) history.replaceState(null, "", hash); location.reload(); }
  else location.href = page.href + hash;
  return true;
}
export const BUSY_TEXT = "取り込み・保存の途中なので、終わってから切り替えてください。";
// 左上のリスト
export function setPicker(say, leave = () => {}) { // leave: 切り替える直前に呼ぶ（元の場所を覚える）
  const el = $("book"), show = () => { el.value = BOOK; };
  el.replaceChildren(...Object.entries(BOOKS).map(([id, b]) => new Option(b.name, id)));
  el.onchange = () => { if (!working) leave(el.value); if (!goBook(el.value)) { show(); say(BUSY_TEXT); } };
  addEventListener("pageshow", show); show(); // 「戻る」で来たときも、開いている本に合わせる
}

// 画面（ダイアログ）のタブ：上のタブで中身を切り替える。開くたびに先頭へ
export function showTab(id, name) {
  const d = $(id);
  for (const b of d.querySelectorAll(".dlg-tabs [data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const p of d.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== name;
  d.dataset.tab = name; d.scrollTop = 0;
  d.dispatchEvent(new CustomEvent("tab", { detail: name }));
}
export function setupTabs() {
  for (const t of document.querySelectorAll("dialog .dlg-tabs")) t.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) showTab(t.closest("dialog").id, b.dataset.tab); });
}

// オフライン用の Service Worker。新しい版に替わったら、画面を一度だけ読み直す（取り込みの途中は読み直さない）
export function registerApp() {
  if (!("serviceWorker" in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded && !working) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => r.update()).catch(() => {});
}
