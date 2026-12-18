// 「戻る」：リンクで同じ本のほかの項目（Must 12 など）や、ほかの本・記憶したフレーズの場所へ移ったとき、上の2段目の左端に「‹ 戻る」を出して、1つ前の場所へ順にたどって戻れるようにする。
// 左上のリストで本を替えたら、たどってきた場所は忘れる。原本は original.js の「‹ 戻る」で戻る。
// 移る前の場所は、このタブを閉じるまで覚えておく（新しいものが最後）。1件の形: { book, hash, label, y, fields }
//   y: 画面の位置　fields: 入力途中の文字
"use strict";
import { BOOK, BOOKS, material } from "./book.js";
import { tell } from "./lookup.js";
import { $, goBook, isBusy, BUSY_TEXT } from "./ui.js";
const KEY = "books-back", RESTORE = "books-back-restore";

const read = key => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
const list = () => { const d = read(KEY); return Array.isArray(d) ? d.filter(p => BOOKS[p?.book]) : []; };
const write = d => { try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* 覚えられなくても、移ることはできる */ } };
const clean = hash => (hash || "").replace(/\/p\d+$/, "").replace(/^#\/?$/, ""); // 一覧から来た印（/p…）は場所に含めない
const same = (a, b) => a.book === b.book && clean(a.hash) === clean(b.hash);
const fields = () => [...document.querySelectorAll('#view textarea, #view input[type="text"], #view input:not([type])')];
const box = () => material ? null : document.getElementById("card"); // 単語・問題の画面は、問題の枠の中が動く

let where = () => null; // いまの場所 { hash, label } を返す
const bar = document.createElement("button"); // 上の2段目の左端に出す、小さな「戻る」だけのボタン
bar.type = "button"; bar.className = "back-go icon"; bar.hidden = true; bar.textContent = "‹ 戻る"; bar.title = "移る前の場所へ戻る";

// 移る直前に呼ぶ。to: 行き先 { book, hash }
export function leaveFor(to) {
  const at = where();
  if (!at) return;
  const place = { book: BOOK, hash: clean(at.hash), label: at.label, y: Math.round(box() ? box().scrollTop : scrollY), fields: fields().map(x => x.value) };
  if (same(place, to)) return;
  write([...list().filter(p => !same(p, place)), place].slice(-10));
}
function draw() {
  const d = list(), at = material ? { book: BOOK, hash: location.hash } : null;
  while (at && d.length && same(d.at(-1), at)) d.pop(); // ほかの方法で元の場所に戻っていたら、もう案内しない
  write(d);
  const p = d.at(-1);
  bar.hidden = !p;
}
function restore() {
  const p = read(RESTORE);
  if (!p || p.book !== BOOK) return;
  sessionStorage.removeItem(RESTORE);
  const now = fields();
  if (now.length === p.fields.length) now.forEach((x, i) => { if (p.fields[i]) x.value = p.fields[i]; });
  // 画面の位置。単語・問題の画面は、データを読んで組み立て終わるまで待つ
  const go = (n = 0) => { const b = box(); if (!b) return scrollTo(0, p.y); if (b.scrollHeight >= p.y + b.clientHeight || n > 30) b.scrollTop = p.y; else setTimeout(() => go(n + 1), 100); };
  go();
}
bar.onclick = () => {
  if (isBusy()) return tell(BUSY_TEXT);
  const d = list(), p = d.pop();
  if (!p) return draw();
  write(d);
  try { sessionStorage.setItem(RESTORE, JSON.stringify(p)); } catch { /* 位置は戻せないが、場所には戻れる */ }
  goBook(p.book, { hash: p.hash || (BOOKS[p.book].set ? "#/" : "") });
  draw();
};

export function setupBack(now) {
  where = now;
  document.querySelector(".subbar").prepend(bar);
  // リンクで移るとき（同じ本の Must 12 など・ほかの本の「教科書で読む」など）は、移る前の場所を覚える
  document.addEventListener("click", e => {
    const a = e.target.closest?.("a[href]");
    if (!a || a.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (a.pathname === location.pathname && a.hash) { // 同じ本の中。目次から開くときと、前後の項目へ進むときは覚えない
      if (clean(location.hash) && clean(a.hash) !== clean(location.hash) && !a.closest(".foot, #toc")) leaveFor({ book: BOOK, hash: a.hash });
      return;
    }
    const id = Object.keys(BOOKS).find(k => k !== BOOK && BOOKS[k].set && new URL(BOOKS[k].page, location.href).pathname === a.pathname);
    if (!id) return;
    if (isBusy()) { e.preventDefault(); return tell(BUSY_TEXT); }
    leaveFor({ book: id, hash: a.hash });
  });
  const arrive = () => setTimeout(() => { draw(); restore(); }); // 画面を組み立てたあとに
  addEventListener("hashchange", arrive);
  // 単語の画面へブラウザーの「戻る」で帰ってきたとき（アドレスに場所が出ないので、本で見分ける）
  const cameBack = () => { if (!material && list().at(-1)?.book === BOOK) write(list().slice(0, -1)); };
  if (performance.getEntriesByType("navigation")[0]?.type === "back_forward") cameBack();
  addEventListener("pageshow", e => { if (e.persisted) { cameBack(); arrive(); } });
  draw(); arrive(); // 画面が開き終わったあとに動くこともあるので、pageshow を待たない
}
// 左上のリストで本を替えるときは、たどってきた場所を忘れる（そこから新しく始める）
export const leaveByList = () => write([]);
