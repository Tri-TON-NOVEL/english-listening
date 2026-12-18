// 原本のページを、今の画面の上に重ねて表示する（教科書と問題集で共通。見た目は original.css）。
// 開くときに履歴を1つ足すので、左上の「‹ 戻る」でも端末の「戻る」でも、読んでいた位置のまま本文に戻れる。
// 画像は、端末に取り込んだものを使う。data.js の pageBlob を参照
import { SET, material } from "./book.js";
import { pageBlob } from "./data.js";
export function setupOriginal(labelOf = null) { // labelOf(本, 番号): 画面に出すページの名前。画像の番号と印刷されたページが違う本で使う
  const books = Object.fromEntries((material?.parts || []).map(p => [p.id, p]));
  const dialog = document.createElement("dialog");
  dialog.className = "original"; dialog.setAttribute("aria-label", "原本のページ");
  dialog.innerHTML = `<div class="bar"><button type="button" data-act="close">‹ 戻る</button>
    <button type="button" data-act="prev" aria-label="前のページ">‹</button><strong aria-live="polite"></strong><button type="button" data-act="next" aria-label="次のページ">›</button>
    <button type="button" data-act="zoom">拡大</button><span class="name"></span>
  </div><div class="sheet" tabindex="0"><img alt=""><p hidden></p></div>`;
  document.body.append(dialog);
  const find = q => dialog.querySelector(q), act = name => find(`[data-act=${name}]`);
  const sheet = find(".sheet"), image = find("img"), error = find(".sheet p");
  let book = null, page = 0, shownUrl = "";

  const zoom = on => { sheet.classList.toggle("z1", on); act("zoom").textContent = on ? "縮小" : "拡大"; };
  function show(n) {
    page = Math.min(book.last, Math.max(book.first, n));
    find("strong").textContent = labelOf ? labelOf(book.id, page) : book.label + page; find(".name").textContent = book.name;
    error.hidden = true; image.hidden = true;
    load(book, page);
    act("prev").disabled = page === book.first; act("next").disabled = page === book.last;
    sheet.scrollTo(0, 0);
  }
  async function load(b, n) {
    const blob = await pageBlob(SET, b.id, n);
    if (b !== book || n !== page || !dialog.open) return; // 待つ間に、ほかのページへ移った
    if (shownUrl) URL.revokeObjectURL(shownUrl);
    shownUrl = blob ? URL.createObjectURL(blob) : "";
    if (!blob) return fail("このページの原本の画像が、この端末にありません。設定の「データ」から取り込んでください。");
    image.alt = `${b.name} の ${labelOf ? labelOf(b.id, n) : n + " ページ"}`; image.src = shownUrl; image.hidden = false;
  }
  const fail = text => { image.hidden = true; error.textContent = text; error.hidden = false; };
  function display(id, n) { book = books[id]; zoom(false); if (!dialog.open) dialog.showModal(); show(n); document.documentElement.style.overflow = "hidden"; }
  function hide() { if (dialog.open) dialog.close(); document.documentElement.style.overflow = ""; }

  image.addEventListener("error", () => fail("この画像を表示できません。データをもう一度取り込んでください。"));
  dialog.addEventListener("cancel", e => { e.preventDefault(); history.back(); });
  dialog.addEventListener("click", e => {
    const a = e.target.closest("[data-act]")?.dataset.act;
    if (a === "prev") show(page - 1); else if (a === "next") show(page + 1);
    else if (a === "zoom") zoom(!sheet.classList.contains("z1")); else if (a === "close") history.back();
  });
  dialog.addEventListener("keydown", e => {
    if (sheet.classList.contains("z1")) return; // 拡大中の左右キーは、紙面の移動に使う
    if (e.key === "ArrowLeft") show(page - 1); else if (e.key === "ArrowRight") show(page + 1);
  });
  addEventListener("popstate", e => { if (books[e.state?.book]) display(e.state.book, e.state.page); else hide(); });
  if (history.state?.page) history.replaceState(null, ""); // 原本を開いたまま再読み込みしたとき
  return (id, n) => { history.pushState({ book: id, page: n }, ""); display(id, n); };
}
