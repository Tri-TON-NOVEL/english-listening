// 「記憶」ボタンと、記憶したフレーズの一覧（どの本でも共通。一覧は画面上の「記憶」で開く）。
// 1件の形: { id, book, text, ja, href, label, spot }
//   id: 記憶した日時（ミリ秒）　href: 元の画面（#/87/3 など）　label: 元の場所の名前
//   spot: 元の画面で目立たせる英文。なければ text と同じ
"use strict";
import { BOOK, BOOKS } from "./book.js";
import { tell } from "./lookup.js";
import { leaveFor } from "./back.js";
import { canSpeak } from "./speech.js";
import { $, esc, goBook, isBusy, BUSY_TEXT } from "./ui.js";
const KEY = "phrases-v1";

export function all() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(d) ? d : []; } catch { return []; }
}
function save(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { tell("記憶できませんでした。ブラウザーの保存領域を確かめてください。"); return false; }
  dispatchEvent(new Event("books-changed")); // 記録が変わった（同期の予約に使う）
  return true;
}
const remove = id => save(all().filter(p => p.id !== id));
const restore = phrase => save([...all().filter(p => p.id !== phrase.id), phrase].sort((a, b) => a.id - b.id));

// ---------- 一覧 ----------
const day = t => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
let removed = null; // 直前に消したもの。「元に戻す」で戻せる
const dialog = document.createElement("dialog");
dialog.id = "phrases-dialog"; dialog.className = "dlg";
dialog.innerHTML = `<form method="dialog"><div class="dlg-head"><div class="dlg-title"><h2>記憶したフレーズ</h2><button value="ok" class="primary dlg-close">閉じる</button></div></div><div id="phrases-body" tabindex="-1"></div></form>`;
document.body.append(dialog);
const row = p => `<li><p class="en" lang="en">${esc(p.text)}</p>${p.ja ? `<p>${esc(p.ja)}</p>` : ""}<p class="hint">${esc(p.label)}　${day(p.id)}</p>
  <div class="acts"><button type="button" class="go" data-jump="${p.id}" aria-label="${esc(p.label)} へ">この場所へ</button>${canSpeak ? `<button type="button" class="say" data-say="${esc(p.text)}">聞く</button>` : ""}<button type="button" class="look" title="選んだ単語をネットの辞書で調べる">調べる</button><button type="button" data-remove="${p.id}">消す</button></div></li>`;
function drawList() {
  const list = all().filter(p => BOOKS[p.book]).reverse(), ids = [BOOK, ...Object.keys(BOOKS).filter(id => id !== BOOK)]; // いまの本を先に
  $("phrases-body").innerHTML = `<p class="hint">${list.length ? `${list.length}件あります。「この場所へ」を押すと、元の問題や説明へ移ります。` : "まだありません。英文の横の「記憶」を押すと、ここに入ります。"}</p>
    ${removed ? '<p class="undone" role="status">1件消しました。<button type="button" class="btn small" data-undo>元に戻す</button></p>' : ""}
    ${ids.map(id => [BOOKS[id], list.filter(p => p.book === id)]).filter(([, g]) => g.length).map(([b, g]) => `<h3>${esc(b.name)}　<span class="hint">${g.length}件</span></h3><ul class="phrases">${g.map(row).join("")}</ul>`).join("")}`;
}
dialog.addEventListener("click", e => {
  const { jump, remove: id, undo } = e.target.closest("button")?.dataset || {};
  if (jump) {
    const p = all().find(x => x.id === +jump);
    if (p && isBusy()) return tell(BUSY_TEXT);
    if (p) { leaveFor({ book: p.book, hash: p.href }); goBook(p.book, { hash: p.href + "/p" + p.id }); }
    dialog.close();
  } else if (id) {
    const p = all().find(x => x.id === +id);
    if (p && remove(p.id)) { removed = p; drawList(); dialog.querySelector("[data-undo]").focus({ preventScroll: true }); }
  } else if (undo != null && restore(removed)) { removed = null; drawList(); $("phrases-body").focus({ preventScroll: true }); }
});
function openPhrases() { removed = null; drawList(); dialog.showModal(); dialog.scrollTop = 0; $("phrases-body").focus({ preventScroll: true }); }

// ---------- ボタン ----------
// class="keep" data-phrase="英文" data-ja="日本語" のボタンを動かす。place() は、今の画面の { href, label, spot } を返す。
export function setupPhrases(place) {
  const draw = () => {
    const buttons = document.querySelectorAll(".keep");
    if (!buttons.length) return;
    const kept = new Set(all().filter(p => p.book === BOOK).map(p => p.text));
    for (const b of buttons) {
      const on = kept.has(b.dataset.phrase), text = on ? "✓ 記憶" : "記憶";
      if (b.textContent !== text) b.textContent = text;
      if (b.getAttribute("aria-pressed") !== String(on)) b.setAttribute("aria-pressed", on);
    }
  };
  document.addEventListener("click", e => {
    const b = e.target.closest?.(".keep");
    if (!b) return;
    const { phrase: text, ja = "" } = b.dataset, list = all(), old = list.find(p => p.book === BOOK && p.text === text);
    if (old) { if (remove(old.id)) tell("記憶を取り消しました。"); }
    else {
      let id = Date.now(); while (list.some(p => p.id === id)) id++;
      if (save([...list, { id, book: BOOK, text, ja, ...place() }])) tell("記憶しました。画面の上の「記憶」で一覧を見られます。");
    }
    draw();
  });
  $("open-phrases").onclick = openPhrases;
  new MutationObserver(draw).observe(document.body, { childList: true, subtree: true });
  const refresh = () => { draw(); if (dialog.open) drawList(); };
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) refresh(); });
  addEventListener("books-synced", refresh); addEventListener("pageshow", draw); draw();
}

// 一覧から来たとき（行き先の後ろに /p記憶した日時 が付く）、その英文（問題なら、その問い）まで動かして目立たせる。見つからなければ false
export function showPhrase(mark) {
  document.querySelectorAll(".phraseHere").forEach(x => x.classList.remove("phraseHere"));
  const phrase = /^p\d+$/.test(mark || "") && all().find(p => "p" + p.id === mark);
  if (!phrase) return false;
  const text = phrase.spot || phrase.text;
  const found = [...document.querySelectorAll("main [data-phrase],main [data-spot]")].filter(x => (x.dataset.phrase || x.dataset.spot) === text);
  let el = found.find(x => x.offsetParent) || found[0];
  if (!el) return false;
  const fold = el.closest("details");
  if (fold && !fold.hidden) fold.open = true;
  while (el && !el.offsetParent) el = el.parentElement;
  el = el?.closest("li,.option,.item,p") || el;
  if (!el) return false;
  el.classList.add("phraseHere"); el.scrollIntoView({ block: "center" });
  return true;
}
