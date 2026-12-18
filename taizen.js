// 参考書（真・英文法大全）の画面。目次から項目を開き、原本のページ画像をそのまま読む。
// 目次・ページの対応・ほかの教材との関連は、取り込んだデータ（taizen.json）から読む。画像の番号は PDF のページで、画面には印刷されたページを出す
import { loadSet, pageBlob, loadQuizBook } from "./data.js";
import { leaveFor } from "./back.js";
import { setupOriginal } from "./original.js";
import { setupShell, setSummary, markTab } from "./shell.js";
import { itemsOf, taizenIndex } from "./taizen-links.js";
import { $, esc, goBook } from "./ui.js";

const data = await loadSet("taizen");
const { parts = [], printed = [], letters = [], links = {} } = data || {};
const items = itemsOf(data), chapters = parts.flatMap(p => p.chapters);
const view = $("view"), NAME = "真・英文法大全", LAST = "taizen-last", TOC = "taizen-toc";
const url = id => "#/" + id;
const name = s => esc(s).replace(/\[(.+?)\]/g, '<span class="box">$1</span>'); // 原本で四角に囲んである語
const plain = s => s.replace(/[[\]]/g, "");
const num = id => /^\d/.test(id) && !id.endsWith("-0") ? id : "";              // 画面に出す番号（「はじめに」や INTRODUCTION には付けない）
const full = x => (num(x.id) ? x.id + " " : "") + plain(x.name);
const chapterName = c => (/^\d/.test(c.id) ? `Chapter ${c.id}　` : "") + c.name;
const pageName = n => printed[n] ? "p." + printed[n] : "番号なし";
const index = await taizenIndex();
const openOriginal = setupOriginal((id, n) => pageName(n));
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 覚えられなくても読める */ } } };

// しおり（ページごと。新しいものが先）と、最近見た項目（8 つまで）。この端末に覚える
const MARKS = "taizen-marks", RECENT = "taizen-recent";
const readList = k => { try { const d = JSON.parse(store.get(k)); return Array.isArray(d) ? d : []; } catch { return []; } };
const itemAt = n => items.find(x => x.from <= n && n <= x.to);
const marked = n => readList(MARKS).some(m => m.n === n);
const pageHref = n => { const x = itemAt(n); return x ? url(x.id) + (printed[n] ? "/" + printed[n] : "") : url(""); };
function toggleMark(n) {
  const list = readList(MARKS), on = !list.some(m => m.n === n);
  store.set(MARKS, JSON.stringify(on ? [{ n, t: Date.now() }, ...list] : list.filter(m => m.n !== n)));
  view.querySelectorAll(`[data-mark="${n}"]`).forEach(b => b.setAttribute("aria-pressed", on));
}
const seen = x => store.set(RECENT, JSON.stringify([x.id, ...readList(RECENT).filter(id => id !== x.id)].slice(0, 8)));
function shelf() {
  const marks = readList(MARKS).filter(m => itemAt(m.n)), recent = readList(RECENT).map(id => items.find(x => x.id === id)).filter(Boolean);
  if (!marks.length && !recent.length) return "";
  return `<div class="shelf">${marks.length ? `<section><h2>しおり</h2><ul>${marks.map(m => `<li><a href="${pageHref(m.n)}">${pageName(m.n)}　${name(full(itemAt(m.n)))}</a><button type="button" class="unmark" data-unmark="${m.n}" aria-label="${pageName(m.n)} のしおりを外す">×</button></li>`).join("")}</ul></section>` : ""}
    ${recent.length ? `<section><h2>最近見た項目</h2><ul>${recent.map(x => `<li><a href="${url(x.id)}">${name(full(x))}</a> <span class="sub">p.${x.page}</span></li>`).join("")}</ul></section>` : ""}</div>`;
}

// ---------- ページの画像 ----------
// 近づいたものから読み込む。大きさは先に確保しておき、読み込んだときに画面が動かないようにする
const sheets = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  .map(n => `<figure class="leaf" data-n="${n}" id="leaf-${n}"><button type="button" data-open="${n}" aria-label="${pageName(n)} を大きく表示"></button><figcaption>${pageName(n)}<button type="button" class="mark" data-mark="${n}" aria-pressed="${marked(n)}" title="しおりを挟む・外す">しおり</button></figcaption></figure>`).join("");
let watch = null, urls = [];
function clearSheets() { watch?.disconnect(); watch = null; urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }
function loadSheets() {
  const mine = watch = new IntersectionObserver(list => {
    for (const e of list) if (e.isIntersecting) { mine.unobserve(e.target); load(e.target, mine); }
  }, { rootMargin: "1200px 0px" });
  view.querySelectorAll(".leaf").forEach(x => mine.observe(x));
}
async function load(leaf, mine) {
  const n = +leaf.dataset.n, blob = await pageBlob("taizen", "taizen", n), box = leaf.querySelector("button");
  if (mine !== watch) return; // 待つ間に、ほかの項目へ移った
  if (!blob) { box.disabled = true; box.textContent = "このページの画像が、この端末にありません。設定の「データ」から取り込んでください。"; return; }
  const src = URL.createObjectURL(blob); urls.push(src);
  box.replaceChildren(Object.assign(new Image(), { src, alt: `${NAME} ${pageName(n)}` }));
}

// ---------- ほかの教材の関連する場所 ----------
let others = null;
async function related(item) {
  others ??= Promise.all([loadSet("forest"), loadSet("oni")]);
  const [forest, oni] = await others, box = $("related");
  if (!box || box.dataset.id !== item.id) return;
  const keys = book => Object.entries(links[book] || {}).filter(([, to]) => to.includes(item.id)).map(([key]) => key);
  const group = (title, list) => list.length ? `<h3>${title}</h3><ul>${list.map(([href, text]) => `<li><a href="${href}">${esc(text)}</a></li>`).join("")}</ul>` : "";
  const must = (book, page) => keys(book).map(no => [no, oni?.[book]?.lessons.find(l => l.no === +no)]).filter(([, l]) => l).map(([no, l]) => [`${page}#/${no}/0`, `Must ${no.padStart(2, "0")}　${l.title}`]);
  const read = keys("forest").map(key => { const [c, s] = key.split("/"), ch = forest?.chapters.find(x => x.id === c), se = ch?.sections.find(x => x.id === s); return se && [`forest.html#/${key}`, `${ch.name}：${se.title.replace(/\*/g, "")}`]; }).filter(Boolean);
  const html = group("総合英語Forest 6th", read) + group("英文法の鬼100則", must("grammar", "grammar.html")) + group("英語ライティングの鬼100則", must("writing", "writing.html"));
  box.innerHTML = html ? "<h2>ほかの教材の関連するところ</h2>" + html : ""; box.hidden = !html;
}

// ---------- 画面 ----------
const row = x => `<li><a href="${url(x.id)}"><span class="no">${num(x.id)}</span><span>${name(x.name)}</span><span class="pg">p.${x.page}</span></a></li>`;
const searchBox = `<label for="q"><b>項目の名前・さくいんの語句・ページ番号から探す</b></label>
  <input id="q" class="search" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例：仮定法、used to、provided、823"><ul class="hits" id="hits" aria-live="polite"></ul>`;
const norm = s => s.normalize("NFKC").toLowerCase().replace(/[〜~～…]/g, "");
// さくいんの語句 1 つ。ページを押すと、そのページを含む項目を開く
const termRow = e => `<li class="term"><b>${e.u ? `<span class="sub">${esc(e.u)} ›</span> ` : ""}${esc(e.t)}</b><span>${index.pageLinks(e).map(l => `<a href="${l.href.replace("taizen.html", "")}" title="${l.item ? esc(full(l.item)) : ""}">p.${l.page}</a>`).join(" ")}</span></li>`;
function setupSearch() {
  const q = $("q"), hits = $("hits");
  const run = () => {
    const text = norm(q.value).trim(), words = text.split(/\s+/).filter(Boolean), no = /^(?:p\.?\s*)?(\d{1,3})$/.exec(text);
    sessionStorage.setItem("taizen-q", q.value);
    const n = no ? printed.indexOf(+no[1]) : -1;
    const found = words.length && !no ? items.filter(x => { const t = norm([x.id, plain(x.name), plain(x.section.name), x.chapter.name].join(" ")); return words.every(w => t.includes(w)); }) : [];
    const terms = words.length && !no && index ? index.search(text) : [];
    hits.innerHTML = (n > 0 ? `<li><button type="button" data-open="${n}">p.${+no[1]} を開く</button></li>` : "")
      + found.map(x => `<li><a href="${url(x.id)}">${num(x.id)} ${name(x.name)}<span>${esc(chapterName(x.chapter))}　p.${x.page}</span></a></li>`).join("")
      + (terms.length ? `<li class="sub">さくいん（${terms.length} 件${terms.length > 40 ? "。先頭の 40 件" : ""}）</li>` + terms.slice(0, 40).map(termRow).join("") : "")
      || (no ? '<li class="sub">このページはありません（白紙のページは入っていません）。</li>' : words.length ? '<li class="sub">目次にもさくいんにも見つかりません。別の言い方で試してください。</li>' : "");
  };
  q.value = sessionStorage.getItem("taizen-q") || ""; q.addEventListener("input", run); run();
}
function home() {
  document.title = NAME;
  const last = items.find(x => x.id === store.get(LAST));
  view.innerHTML = `<h1>${NAME}</h1>${last ? `<p><a class="btn primary" href="${url(last.id)}">続きから読む：${name(full(last))}</a></p>` : ""}${shelf()}${searchBox}
    ${parts.map(p => `<h2>${esc(p.name)}</h2><ol class="toc">${p.chapters.map(c => `<li><a href="${url(c.id)}">${esc(chapterName(c))}</a><div class="sub">p.${c.page}　${c.sections.filter(s => s.name).map(s => name(s.name)).join("／") || c.sections.flatMap(s => s.items).map(x => name(x.name)).join("／")}</div></li>`).join("")}</ol>`).join("")}`;
  setupSearch();
}
function chapterPage(c) {
  document.title = c.name + "｜" + NAME;
  const at = chapters.indexOf(c), prev = chapters[at - 1], next = chapters[at + 1];
  view.innerHTML = `<p class="sub"><a href="#/">目次</a></p><h1>${esc(chapterName(c))}</h1>
    ${c.sections.map(s => `${s.name ? `<h2>${s.id}　${name(s.name)}</h2>` : ""}<ol class="items">${s.items.map(row).join("")}</ol>`).join("")}
    <div class="foot">${prev ? `<a href="${url(prev.id)}">‹ ${esc(chapterName(prev))}</a>` : ""}${next ? `<a href="${url(next.id)}">${esc(chapterName(next))} ›</a>` : ""}</div>`;
}
function itemPage(x, page) { // page: さくいんから来たときの印刷ページ。そのページを目立たせて、そこまで動かす
  document.title = full(x) + "｜" + NAME;
  const at = items.findIndex(i => i.id === x.id), prev = items[at - 1], next = items[at + 1];
  view.innerHTML = `<p class="sub"><a href="${url(x.chapter.id)}">${esc(chapterName(x.chapter))}</a>${x.section.name ? "　" + name(x.section.name) : ""}</p><h1>${name(full(x))}</h1>
    ${sheets(x.from, x.to)}<div class="refs" id="related" data-id="${x.id}" hidden></div>
    <div class="foot">${prev ? `<a href="${url(prev.id)}">‹ ${name(full(prev))}</a>` : ""}${next ? `<a href="${url(next.id)}">${name(full(next))} ›</a>` : ""}</div>`;
  loadSheets(); related(x); store.set(LAST, x.id); seen(x);
  const leaf = page && $("leaf-" + printed.indexOf(page));
  if (leaf) { leaf.classList.add("here"); requestAnimationFrame(() => leaf.scrollIntoView()); }
}
function indexPage() {
  document.title = "さくいん｜" + NAME;
  const [ja, en] = ["B-9", "B-10"].map(id => items.find(x => x.id === id));
  view.innerHTML = `<h1>さくいん</h1><p>語句を入れると、さくいんから載っているページを探せます。下には原本のさくいんのページもあります。</p>${searchBox}
    <p class="letters"><button type="button" data-to="${ja.from}">日本語</button>${letters.map(l => `<button type="button" data-to="${l.at}">${l.letter}</button>`).join("")}</p>
    ${sheets(ja.from, en.to)}<p><button type="button" data-to="top">番号を入れる欄へ戻る</button></p>`;
  setupSearch(); loadSheets();
}

// ---------- 間違えた問題（でる1000問・語彙熟語1000問）を、大全の項目ごとにまとめる ----------
// 問題と大全の項目は、さくいんでつなぐ（問題の解説の下に出すものと同じ）。記録は、この端末のもの
const QUIZZES = { deru: "でる1000問", goi: "語彙・熟語1000問" }, MISS = "taizen-missed";
let quizzes = null;
const recordOf = book => { try { return JSON.parse(localStorage.getItem(book + "-progress-v1")) || {}; } catch { return {}; } };
const qRow = ({ q, terms }) => `<li><button type="button" class="linkish" data-quiz="${q.book}/${q.key}">${QUIZZES[q.book].replace(/1000問$/, "")} ${q.id}</button>
  <span class="q-en">${esc(q.quiz.parts[0])}<b>${esc(q.quiz.choices[q.quiz.answer])}</b>${esc(q.quiz.parts.slice(1).join(" "))}</span>
  <span class="sub">× ${q.rec.x || 0}・○ ${q.rec.c || 0}${q.rec.r === 0 ? "・前回×" : ""}${terms?.length ? "　さくいん：" + terms.map(e => esc(e.t)).join("、") : ""}</span></li>`;
async function missedPage() {
  document.title = "間違えた問題｜" + NAME;
  view.innerHTML = "<h1>間違えた問題</h1><p class=\"sub\">読み込んでいます…</p>";
  quizzes ??= Promise.all(Object.keys(QUIZZES).map(async b => [b, await loadQuizBook(b)]));
  const books = await quizzes;
  if (location.hash !== "#/missed") return; // 待つ間に、ほかの画面へ移った
  const mode = store.get(MISS) || "last", list = [];
  for (const [b, qs] of books) {
    const P = recordOf(b);
    for (const q of qs || []) { const rec = P[q.key]; if (rec?.x && (mode === "all" || rec.r === 0)) list.push({ ...q, book: b, rec }); }
  }
  const groups = new Map(), wide = new Map(), none = [];
  for (const q of list) {
    const terms = index ? index.forQuiz(q) : [], its = [...new Set(terms.flatMap(e => index.pageLinks(e).map(l => l.item).filter(Boolean)))];
    if (!terms.length) none.push({ q });
    else if (its.length <= 3) for (const x of its) { if (!groups.has(x)) groups.set(x, []); groups.get(x).push({ q, terms }); }
    else { const e = terms[0]; if (!wide.has(e)) wide.set(e, []); wide.get(e).push({ q, terms }); } // いくつもの項目に載っている語（for・to など）
  }
  const order = [...groups].sort((a, b) => b[1].length - a[1].length || items.indexOf(a[0]) - items.indexOf(b[0]));
  const missing = books.filter(([, qs]) => !qs).map(([b]) => QUIZZES[b]);
  view.innerHTML = `<h1>間違えた問題</h1>
    <p>でる1000問・語彙熟語1000問で間違えた問題を、関係する大全の項目ごとにまとめました。多い項目ほど上に出ます。問題を押すと、その問題を開きます。</p>
    <p class="choice-row"><button type="button" data-miss="last" aria-pressed="${mode === "last"}">前回×の問題</button><button type="button" data-miss="all" aria-pressed="${mode === "all"}">一度でも×の問題</button></p>
    <p class="sub">${list.length} 問（${order.length} 項目）。1つの問題が、いくつかの項目に出ることがあります。この端末の記録から数えています。ほかの端末で解いた分は、その本の画面で同期すると入ります。${missing.length ? `${missing.join("・")}は、この端末に取り込まれていません。` : ""}</p>
    ${list.length ? "" : "<p>まだ間違えた問題はありません。</p>"}
    ${order.map(([x, qs]) => `<section class="missed"><h2><a href="${url(x.id)}">${name(full(x))}</a> <span class="count">${qs.length} 問</span></h2><p class="sub">${esc(chapterName(x.chapter))}　p.${x.page}</p><ul class="q-list">${qs.map(qRow).join("")}</ul></section>`).join("")}
    ${wide.size ? `<section class="missed"><h2>いくつもの項目に載っている語</h2><p class="sub">for・to のような語は大全のあちこちに出てくるので、項目を1つに決めていません。語を押すと、さくいんで探します。</p>${[...wide].map(([e, qs]) => `<h3><button type="button" class="linkish" data-term="${esc(e.t)}">${esc(e.t)}</button> <span class="count">${qs.length} 問</span></h3><ul class="q-list">${qs.map(qRow).join("")}</ul>`).join("")}</section>` : ""}
    ${none.length ? `<details class="missed"><summary>大全のさくいんでは見つからない問題（${none.length} 問）</summary><ul class="q-list">${none.map(qRow).join("")}</ul></details>` : ""}`;
}
view.addEventListener("click", e => {
  const b = e.target.closest("[data-miss], [data-quiz], [data-term]");
  if (!b) return;
  if (b.dataset.miss) { store.set(MISS, b.dataset.miss); missedPage(); return; }
  if (b.dataset.term) { sessionStorage.setItem("taizen-q", b.dataset.term); location.hash = "#/index"; return; }
  const [book, key] = b.dataset.quiz.split("/"), hash = "#/" + key;
  leaveFor({ book, hash }); goBook(book, { hash });
});

// ---------- 左の目次 ----------
let chapter = null, current = null;
const choice = () => { try { return JSON.parse(store.get(TOC)) || {}; } catch { return {}; } };
function drawToc() {
  const picks = choice();
  $("toc").innerHTML = chapters.map(c => {
    const open = picks[c.id] ?? c === chapter;
    return `<div class="chapter${current && c === chapter ? " here" : ""}"><button type="button" data-toggle="${c.id}" aria-expanded="${open}" aria-controls="toc-${c.id}" aria-label="${esc(c.name)}の項目"></button><a href="${url(c.id)}"${!current && c === chapter ? ' aria-current="page"' : ""}>${/^\d/.test(c.id) ? c.id + "　" : ""}${esc(c.name)}</a></div><ol id="toc-${c.id}"${open ? "" : " hidden"}>${c.sections.flatMap(s => s.items).map(x => `<li><a href="${url(x.id)}"${x.id === current?.id ? ' aria-current="page"' : ""}>${name(full(x))}</a></li>`).join("")}</ol>`;
  }).join("");
  const here = $("toc").querySelector("[aria-current]"); // 長いので、いまの項目が見える所まで、目次の中だけを動かす
  if (here) { const a = here.getBoundingClientRect(), b = $("toc").getBoundingClientRect(); if (a.top < b.top || a.bottom > b.bottom) $("toc").scrollTop += a.top - b.top - b.height / 3; }
}
$("toc").addEventListener("click", e => {
  const b = e.target.closest("[data-toggle]");
  if (!b) return;
  const id = b.dataset.toggle, open = b.getAttribute("aria-expanded") !== "true";
  store.set(TOC, JSON.stringify({ ...choice(), [id]: open }));
  b.setAttribute("aria-expanded", open); $("toc-" + id).hidden = !open;
});

let first = true;
function route() {
  const [, id = "", at] = location.hash.split("/");
  clearSheets();
  current = items.find(x => x.id === id) || null; chapter = current?.chapter || chapters.find(c => c.id === id) || null;
  if (current) itemPage(current, +at); else if (chapter) chapterPage(chapter); else if (id === "index") indexPage(); else if (id === "missed") missedPage(); else home();
  drawToc(); markTab({ index: 1, missed: 2 }[id] ?? 0);
  setSummary(current ? full(current) : chapter ? chapterName(chapter) : id === "index" ? "さくいん" : id === "missed" ? "間違えた問題" : `${chapters.filter(c => /^\d/.test(c.id)).length}章・${items.filter(x => num(x.id)).length}項目`);
  if (!(current && at)) scrollTo(0, 0);
  if (!first) view.focus({ preventScroll: true });
  first = false;
}
view.addEventListener("click", e => {
  const { open, to } = e.target.closest("button")?.dataset || {};
  const { mark, unmark } = e.target.closest("button")?.dataset || {};
  if (mark) return toggleMark(+mark);
  if (unmark) { toggleMark(+unmark); return home(); }
  if (open) openOriginal("taizen", +open);
  if (to === "top") { scrollTo(0, 0); $("q").focus(); } else if (to) $("leaf-" + to).scrollIntoView();
});
setupShell({ tabs: [["目次", "#/"], ["さくいん", "#/index"], ["間違えた問題", "#/missed"]], ready: !!data, place: () => ({ href: location.hash, label: current ? full(current) : "目次" }) });
if (data) { addEventListener("hashchange", route); route(); }
