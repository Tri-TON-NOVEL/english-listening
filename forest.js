// 教科書（総合英語Forest 6th）の画面。文章は取り込んだデータ（forest.json）から読む
import { loadSet } from "./data.js";
import { timeline, roles, scale } from "./figure.js";
import * as reads from "./reads.js";
import { setupShell, setSummary, markTab } from "./shell.js";
import { setupOriginal } from "./original.js";
import { actButtons, hush } from "./speech.js";
import { showPhrase } from "./phrases.js";
import { taizenFor, taizenIndex } from "./taizen-links.js";

const data = await loadSet("forest");
const { chapters = [], total = 0 } = data || {};
const taizen = await taizenFor("forest");
const taizenIdx = await taizenIndex();

const $ = id => document.getElementById(id);
const view = $("view");
const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const bold = s => s.replace(/\*\*(?!\*)(.+?)\*\*/g, "<b>$1</b>");
const ja = s => bold(esc(s)).replace(/\*(.+?)\*/g, '<i class="en" lang="en">$1</i>');
const en = s => `<span class="en" lang="en">${bold(esc(s))}</span>`;
const plain = s => s.replace(/\*/g, "");
const url = (c, id, at) => `#/${c.id}/${id}${at ? "/" + at : ""}`;
const pagesOf = list => list.flatMap(c => c.sections.map(s => ({ c, s })));

// ---------- 部品 ----------
const originals = pages => pages?.length ? `<div>${pages.map(n => `<button type="button" class="orig" data-page="${n}">原本 p.${n}</button>`).join("")}</div>` : "";
const examples = list => `<ul class="ex">${list.map(([e, j, tag, no]) => `<li class="${no || ""}">${tag ? `<span class="tag">${ja(tag)}</span>` : ""}<span>${no ? "✗ " : ""}${en(e)}</span><span class="ja">${ja(j)}</span>${no ? "" : `${actButtons(plain(e), plain(j))}`}</li>`).join("")}</ul>`;
const table = t => `<div class="scroll"><table class="stack"><thead><tr>${t.head.map(c => `<th>${ja(c)}</th>`).join("")}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map(c => `<td>${ja(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const block = b => (b.h ? `<h2 id="${b.id}">${ja(b.h)}</h2>` : "")
  + (b.p ? `<p>${ja(b.p)}</p>` : "")
  + (b.fig ? `<figure>${timeline(b.fig, b.alt)}<figcaption>${ja(b.cap)}</figcaption></figure>` : "")
  + (b.roles ? `<figure>${roles(b.roles, b.alt)}<figcaption>${ja(b.cap)}</figcaption></figure>` : "")
  + (b.scale ? `<figure>${scale(b.scale, b.alt)}<figcaption>${ja(b.cap)}</figcaption></figure>` : "")
  + (b.table ? table(b.table) : "")
  + (b.ex ? examples(b.ex) : "")
  + (b.pair ? `<div class="pair">${b.pair.map(([t, e, j]) => `<div><h3>${ja(t)}</h3><p>${en(e)}</p><p>${ja(j)}</p></div>`).join("")}</div>` : "")
  + (b.after ? `<p>${ja(b.after)}</p>` : "") + originals(b.orig);

const practice = (name, page, list) => list?.length ? `<h3>${name}</h3><ul>${list.map(([n, t]) => `<li><a href="${page}#/${n}/0">Must ${String(n).padStart(2, "0")}</a>　${ja(t)}</li>`).join("")}</ul>` : "";

// 節の題名に出てくる、大全のさくいんの語句（載っているページへ飛ぶ）
const taizenTerms = s => { const list = taizenIdx?.forText({ ja: plain(s.title) + " " + plain(s.short), en: plain(s.short) }) || []; return list.length ? `<h2>大全のさくいんで引く</h2><ul class="book-note taizen-terms">${list.map(e => `<li><b>${esc(e.t)}</b>　${taizenIdx.pageLinks(e).map(l => `<a href="${l.href}"${l.item ? ` title="${esc(l.item.name.replace(/[[\]]/g, ""))}"` : ""}>p.${l.page}</a>`).join(" ")}</li>`).join("")}</ul>` : ""; };
const taizenRefs = key => { const list = taizen(key); return list.length ? `<h2>参考書で詳しく読む（真・英文法大全）</h2><ul>${list.map(x => `<li><a href="${x.href}">${esc((/^\d/.test(x.id) ? x.id + " " : "") + x.name.replace(/[[\]]/g, ""))}</a>　<span class="sub">p.${x.page}</span></li>`).join("")}</ul>` : ""; };

// ---------- 読んだ回数 ----------
const keyOf = (c, s) => c.id + "/" + s.id;
const when = t => { const d = new Date(t), y = d.getFullYear(); return (y === new Date().getFullYear() ? "" : y + "/") + `${d.getMonth() + 1}/${d.getDate()}`; };
const whenLong = t => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const countText = times => times.length ? `${times.length}回読んだ・前回 ${when(times.at(-1))}` : "まだ読んでいない";

// 節を開いてから、最初と最後の両方が画面に入り、合わせて MIN_SECONDS 秒以上たったら「1回読んだ」と数える。
// 同じ節を GAP 分以内に開き直したときは、同じ1回とみなす。
const MIN_SECONDS = 20, GAP = 10;
let visit = null;
function startVisit(key) {
  endVisit();
  const v = visit = { key, seconds: 0, top: false, end: false, counted: null, done: false };
  v.watch = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { if (e.target.tagName === "H1") v.top = true; else v.end = true; } check(); });
  v.watch.observe(view.querySelector("h1")); v.watch.observe($("readBox"));
  v.timer = setInterval(() => { if (!document.hidden) { v.seconds++; check(); } }, 1000);
  function check() {
    if (v.done || !v.top || !v.end || v.seconds < MIN_SECONDS) return;
    v.done = true;
    if (Date.now() - (reads.of(key).at(-1) || 0) > GAP * 60000) v.counted = reads.add(key);
    drawRead();
  }
  drawRead();
}
function endVisit() { if (visit) { visit.watch.disconnect(); clearInterval(visit.timer); visit = null; } }
function drawRead() {
  const box = $("readBox"); if (!box || !visit) return;
  const times = reads.of(visit.key), mine = visit.counted && times.includes(visit.counted);
  box.innerHTML = `<p role="status"><b>${times.length ? `この節を${times.length}回読みました` : "この節は、まだ読んだ記録がありません"}</b><span class="sub">${mine ? "今回の分も記録しました" : times.length ? "前回 " + whenLong(times.at(-1)) : ""}</span></p>
    <div>${mine ? '<button type="button" data-read="cancel">今回を取り消す</button>' : '<button type="button" data-read="add">1回読んだと記録する</button>'} <a href="#/history">履歴を見る</a></div>`;
  drawToc();
}

// ---------- 履歴の画面 ----------
let opened = new Set();
function historyPage() {
  document.title = "読んだ履歴｜読んでわかる英文法";
  const d = reads.all(), total = Object.values(d).reduce((n, t) => n + t.length, 0);
  view.innerHTML = `<h1>読んだ履歴</h1><p>${total ? `これまでに、合わせて${total}回読みました。` : "まだ記録がありません。節を最後まで読むと、自動で記録されます。"}</p>
    ${reads.canUndo() ? '<p class="undo" role="status">履歴を消しました。<button type="button" data-hist="undo">元に戻す</button></p>' : ""}
    ${chapters.map(c => {
      const n = c.sections.reduce((m, s) => m + (d[keyOf(c, s)] || []).length, 0), done = c.sections.filter(s => d[keyOf(c, s)]).length;
      return `<section><div class="histHead"><h2>${esc(c.name)}</h2><span class="sub">${c.sections.length}節のうち${done}節・合計${n}回</span>${n ? `<button type="button" data-hist="chapter" data-key="${c.id}">この章の履歴を消す</button>` : ""}</div>
      <ul class="hist">${c.sections.map(s => {
        const key = keyOf(c, s), times = d[key] || [];
        return `<li><div><a href="${url(c, s.id)}">${ja(s.short)}</a><span class="sub">${countText(times)}</span></div>${times.length ? `<details data-key="${key}"${opened.has(key) ? " open" : ""}><summary>日時を見る・消す</summary><ul>${times.map(t => `<li><span>${whenLong(t)}</span><button type="button" data-hist="one" data-key="${key}" data-time="${t}" aria-label="${whenLong(t)} の記録を消す">消す</button></li>`).reverse().join("")}</ul><button type="button" data-hist="item" data-key="${key}">この項目の履歴をすべて消す</button></details>` : ""}</li>`;
      }).join("")}</ul></section>`;
    }).join("")}
    ${total ? '<div class="refs"><h2>すべて消す</h2><p>すべての章の履歴を消して、最初の状態に戻します。</p><button type="button" class="danger" data-hist="all">履歴をすべて消す</button></div>' : ""}
    <p class="sub">履歴はこの端末に保存され、「同期する」でほかの端末と共有できます。問題集の記録とは別なので、ここで消しても問題集の記録は残ります。</p>`;
  view.querySelectorAll("details").forEach(x => x.addEventListener("toggle", () => x.open ? opened.add(x.dataset.key) : opened.delete(x.dataset.key)));
}
function onHistory(b) {
  const { hist, key, time } = b.dataset;
  if (hist === "undo") reads.undo();
  else if (hist === "one") reads.remove((k, t) => k === key && t === Number(time));
  else if (hist === "item") reads.remove(k => k === key);
  else if (hist === "chapter") { if (!confirm(`「${chapters.find(c => c.id === key).name}」の章の履歴を、すべて消しますか？`)) return; reads.remove(k => k.startsWith(key + "/")); }
  else if (hist === "all") { if (!confirm("すべての章の履歴を消しますか？")) return; reads.remove(() => true); }
  historyPage(); drawToc();
  if (hist !== "undo") view.querySelector("[data-hist=undo]")?.focus({ preventScroll: true });
}

// ---------- 画面 ----------

const readCount = c => { const d = reads.all(), n = c.sections.filter(s => d[keyOf(c, s)]).length; return `${c.sections.length}節のうち${n}節を読んだ`; };
function home() {
  document.title = "読んでわかる英文法";
  view.innerHTML = `<h1>読んでわかる英文法</h1><p>総合英語Forest 6thの内容を、疑問から読み直せるようにした教科書です。</p>
    <label for="q"><b>言いたいことや、英語から探す</b></label>
    <input id="q" class="search" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例：したことがある、かもしれない、by"><ul class="hits" id="hits" aria-live="polite"></ul>
    <h2>章から読む</h2><ol class="toc">${chapters.map(c => `<li><a href="#/${c.id}">${c.name}</a><div class="sub">${ja(c.lead)}<br><span class="count">原本 ${c.source}　${readCount(c)}</span></div></li>`).join("")}</ol>
    <p class="sub">原本の全${total}章をもとに、${chapters.length}のテーマにまとめています。</p>`;
  const q = $("q"), hits = $("hits");
  const search = () => {
    const words = q.value.trim().toLowerCase().replace(/[〜~]/g, "").split(/\s+/).filter(Boolean);
    sessionStorage.setItem("grammar-book-q", q.value);
    const found = words.length ? chapters.flatMap(c => c.index.filter(r => words.every(w => (r[0] + " " + r[3]).toLowerCase().includes(w))).map(r => [c, ...r])) : [];
    hits.innerHTML = found.map(([c, label, id, at]) => `<li><a href="${url(c, id, at)}">${esc(label)}<span>${c.name}：${ja(c.sections.find(s => s.id === id).title)}</span></a></li>`).join("")
      || (words.length ? '<li class="sub">見つかりません。別の言い方で試してください。</li>' : "");
  };
  q.value = sessionStorage.getItem("grammar-book-q") || ""; q.addEventListener("input", search); search();
}

function chapterPage(c) {
  document.title = c.name + "｜読んでわかる英文法";
  view.innerHTML = `<p class="sub"><a href="#/">すべての章</a>　原本 ${c.source}</p><h1>${c.name}</h1><p>${ja(c.lead)}</p>
    <h2>疑問から読む</h2><ol class="toc">${c.sections.map(s => `<li><a href="${url(c, s.id)}">${ja(s.title)}</a><div class="sub">${ja(s.short)}　<span class="count">${countText(reads.of(keyOf(c, s)))}</span></div></li>`).join("")}</ol>
    <h2>${c.compare}</h2><div class="scroll"><table class="stack"><thead><tr><th>英語</th><th>伝わること</th><th></th></tr></thead><tbody>${c.overview.map(([e, j, id]) => `<tr><td>${en(e)}</td><td>${ja(j)}</td><td><a href="${url(c, id)}" aria-label="${esc(plain(e))} の説明を読む">読む</a></td></tr>`).join("")}</tbody></table></div>`;
}

function section(c, s) {
  const list = pagesOf(chapters), at = list.findIndex(x => x.s === s), prev = list[at - 1], next = list[at + 1];
  const name = x => (x.c === c ? "" : x.c.name + "：") + ja(x.s.title);
  document.title = plain(s.title) + "｜読んでわかる英文法";
  view.innerHTML = `<p class="sub"><a href="#/${c.id}">${c.name}</a>　${ja(s.short)}</p><h1>${ja(s.title)}</h1><p class="answer">${ja(s.answer)}</p>${s.body.map(block).join("")}
    <div id="readBox" class="readBox"></div><div class="refs">${s.must || s.write ? "<h2>問題で練習する</h2>" : ""}${practice("英文法の鬼100則", "grammar.html", s.must)}${practice("英語ライティングの鬼100則", "writing.html", s.write)}
    ${taizenRefs(keyOf(c, s))}${taizenTerms(s)}
    <h2>原本で確かめる（総合英語Forest 6th）</h2>${originals([...new Set([...s.pages, ...s.body.flatMap(b => b.orig || [])])].sort((a, b) => a - b))}</div>
    <div class="foot">${prev ? `<a href="${url(prev.c, prev.s.id)}">‹ ${name(prev)}</a>` : ""}${next ? `<a href="${url(next.c, next.s.id)}">${name(next)} ›</a>` : ""}</div>`;
}

let shown = null, current = null;
// 左の目次。ふだんは読んでいる章だけを開く。手で開閉した章は、次に開いたときもそのままにする。
const TOC = "grammar-book-toc";
const tocChoice = () => { try { return JSON.parse(localStorage.getItem(TOC)) || {}; } catch { return {}; } };
const isOpen = c => tocChoice()[c.id] ?? (c.sections.includes(current) || shown === c.id);
function drawToc() {
  $("toc").innerHTML = chapters.map(c => {
    const open = isOpen(c), here = c.sections.includes(current);
    return `<div class="chapter${here ? " here" : ""}"><button type="button" data-toggle="${c.id}" aria-expanded="${open}" aria-controls="toc-${c.id}" aria-label="${c.name}の節"></button><a href="#/${c.id}"${shown === c.id ? ' aria-current="page"' : ""}>${c.name}</a></div><ol id="toc-${c.id}"${open ? "" : " hidden"}>`
      + c.sections.map(x => { const n = reads.of(keyOf(c, x)).length; return `<li><a href="${url(c, x.id)}"${x === current ? ' aria-current="page"' : ""}>${ja(x.short)}${n ? `<span class="n" aria-label="${n}回読んだ">${n}回</span>` : ""}</a></li>`; }).join("") + "</ol>";
  }).join("");
}
$("toc").addEventListener("click", e => {
  const b = e.target.closest("[data-toggle]");
  if (!b) return;
  const id = b.dataset.toggle, open = b.getAttribute("aria-expanded") !== "true";
  try { localStorage.setItem(TOC, JSON.stringify({ ...tocChoice(), [id]: open })); } catch { /* 保存できなくても開閉はできる */ }
  b.setAttribute("aria-expanded", open); $("toc-" + id).hidden = !open;
});

const draw = () => { const c = chapters.find(x => x.id === shown); if (shown === "history") historyPage(); else if (c) chapterPage(c); else home(); };
function route() {
  const [, top, id, at] = location.hash.split("/"), c = chapters.find(x => x.id === top), s = c?.sections.find(x => x.id === id);
  hush();
  const key = s ? keyOf(c, s) : c ? c.id : top === "history" ? "history" : "";
  const first = shown === null, same = shown === key;
  current = s || null; shown = key;
  if (!same) { endVisit(); reads.forgetUndo(); if (s) { section(c, s); startVisit(key); } else draw(); }
  drawToc();
  markTab(key === "history" ? 1 : 0);
  setSummary(s ? c.name + "：" + plain(s.short) : c ? c.name : key === "history" ? "読んだ履歴" : `${pagesOf(chapters).length}節のうち${pagesOf(chapters).filter(x => reads.of(keyOf(x.c, x.s)).length).length}節を読んだ`);
  const target = at && $(at);
  if (target) target.scrollIntoView(); else if (!showPhrase(at)) scrollTo(0, 0);
  if (!first) view.focus({ preventScroll: true });
}

const openOriginal = setupOriginal();

view.addEventListener("click", e => {
  const p = e.target.closest("[data-page]");
  if (p) openOriginal("forest", Number(p.dataset.page));
  const h = e.target.closest("[data-hist]"), r = e.target.closest("[data-read]");
  if (h) onHistory(h);
  if (r && visit) {
    if (r.dataset.read === "add") { visit.done = true; visit.counted = reads.add(visit.key); }
    else { const t = visit.counted, k = visit.key; visit.counted = null; reads.remove((key, time) => key === k && time === t); }
    drawRead(); $("readBox").querySelector("button").focus({ preventScroll: true });
  }
});
setupShell({ tabs: [["目次", "#/"], ["履歴", "#/history"]], ready: !!data,
  place: () => { const c = chapters.find(x => x.sections.includes(current)); return { href: url(c, current.id), label: c.name + "：" + plain(current.short) }; } });
if (data) {
  addEventListener("hashchange", route);
  reads.onOtherTab(() => { drawToc(); if (visit) drawRead(); else draw(); });
  route();
}
