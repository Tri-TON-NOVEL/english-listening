// 「元の場所へ戻る」：ほかの本や、記憶したフレーズの場所へ移ったとき、上の段の下に帯を出して、移る前の場所へ戻れるようにする。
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
const bar = document.createElement("section");
bar.className = "backbar"; bar.hidden = true; bar.setAttribute("aria-label", "元の場所");
bar.innerHTML = '<button type="button" class="back-go">‹ 元の場所へ戻る</button><span class="back-label"></span><button type="button" class="back-off" aria-label="「元の場所へ戻る」を消す" title="消す">×</button>';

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
  bar.hidden = !p; document.body.classList.toggle("has-back", !!p);
  if (p) bar.querySelector(".back-label").textContent = BOOKS[p.book].name + "：" + p.label;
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
bar.querySelector(".back-go").onclick = () => {
  if (isBusy()) return tell(BUSY_TEXT);
  const d = list(), p = d.pop();
  if (!p) return draw();
  write(d);
  try { sessionStorage.setItem(RESTORE, JSON.stringify(p)); } catch { /* 位置は戻せないが、場所には戻れる */ }
  goBook(p.book, { hash: p.hash || (BOOKS[p.book].set ? "#/" : "") });
  draw();
};
bar.querySelector(".back-off").onclick = () => { write([]); draw(); };

export function setupBack(now) {
  where = now;
  document.querySelector(".subbar").after(bar);
  // ほかの本への普通のリンク（教科書で読む・Must 12 など）
  document.addEventListener("click", e => {
    const a = e.target.closest?.("a[href]");
    if (!a || a.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey) return;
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
// 左上のリストで本を替えるとき。目次を開いているだけなら覚えない
export const leaveByList = id => { const at = where(); if (at && (!material || clean(at.hash))) leaveFor({ book: id, hash: "" }); };
