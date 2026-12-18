// 英熟語の鬼100則の画面。本の中身（熟語・説明・例文・復習問題）は、取り込んだデータ（oni.json の idioms）から読む
import { loadSet } from "./data.js";
import { setupOriginal } from "./original.js";
import { setupShell, setSummary, markTab } from "./shell.js";
import { actButtons, hush } from "./speech.js";
import { showPhrase } from "./phrases.js";

const data = (await loadSet("oni"))?.idioms;
const { lessons = [], chapters = [], about = { name: "英熟語の鬼100則" } } = data || {};
const KEY = "idioms-lab-v1"; // read: { 項目番号: 読み終えた日 } / quiz: { "項目-問題": { ok, misses, day } }
const openOriginal = setupOriginal();
const view = document.getElementById("view");

let state = { read: {}, quiz: {} };
const load = () => { try { state = { read: {}, quiz: {}, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* 壊れた記録は読まない */ } };
load();
const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); dispatchEvent(new Event("books-changed")); };
const today = () => new Date().toLocaleDateString("sv-SE");

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, "");
    else if (value !== false && value != null) el.setAttribute(key, value);
  }
  el.append(...children.flat().filter(child => child != null));
  return el;
}
const english = text => h("span", { class: "en", lang: "en" }, text);
const acts = (text, ja) => { const box = h("span"); box.innerHTML = actButtons(text, ja); return box.firstChild; };
const button = (label, onclick, primary) => h("button", { type: "button", class: primary ? "primary" : null, onclick }, label);
const two = n => String(n).padStart(2, "0");
const mustName = l => "Must " + two(l.no) + "　" + l.title;
const idiomsOf = l => l.blocks.filter(b => b.k === "idiom");
const quizKey = (no, i) => no + "-" + i;
let here = null; // 「記憶」したときの場所

// ---------- 並べ替え問題 ----------
// 「( a, b, c ).」の括弧の中が並べ替える語句。括弧の前後は、そのまま文に入る
function parseQuiz(q) {
  const m = /^(.*?)[（(]([^()（）]*,[^()（）]*)[)）](.*)$/.exec(q || "");
  if (!m) return null;
  return { pre: m[1].trim(), words: m[2].split(/\s*,\s*/).map(w => w.trim()).filter(Boolean), post: m[3].trim() };
}
const norm = s => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
const joinText = parts => parts.filter(Boolean).join(" ").replace(/\s+([.,!?;:])/g, "$1");

function renderQuiz(lesson, q, i) {
  const key = quizKey(lesson.no, i), parsed = parseQuiz(q.q), record = () => state.quiz[key];
  const box = h("div", { class: "item quiz", id: "q" + i });
  const result = h("div");
  const answer = () => h("p", { class: "answer" }, english(q.a), " ", acts(q.a, q.ja));
  const mark = ok => {
    const was = record();
    state.quiz[key] = { ok, misses: (was?.misses || 0) + (ok ? 0 : 1), day: today() };
    save();
  };
  const status = () => { const r = record(); return r ? h("span", { class: "sub" }, r.ok ? "　前回：○" : "　前回：×（" + r.misses + "回）") : ""; };
  const head = h("p", {}, h("b", {}, (i + 1) + ".　"), q.ja, status());
  if (!parsed || !q.a) { // 書き換えなど、並べ替えでない問題
    box.append(head, q.q ? h("p", { class: "en", lang: "en" }, q.q) : "", h("div", { class: "row" }, button("答えを見る", e => { e.target.remove(); result.replaceChildren(answer()); })), result);
    return box;
  }
  let picked = [];
  const line = h("p", { class: "built", lang: "en" }), pool = h("div", { class: "chips" });
  const draw = () => {
    const used = new Set(picked);
    line.replaceChildren(...(parsed.pre ? [english(parsed.pre), " "] : []),
      ...picked.map((w, k) => h("button", { type: "button", class: "chip on", onclick: () => { picked.splice(k, 1); draw(); } }, parsed.words[w])),
      picked.length < parsed.words.length ? h("span", { class: "blank" }, "　") : "",
      ...(parsed.post ? [" ", english(parsed.post)] : []));
    pool.replaceChildren(...parsed.words.map((w, k) => h("button", { type: "button", class: "chip", disabled: used.has(k), onclick: () => { picked.push(k); draw(); } }, w)));
  };
  const check = () => {
    const ok = norm(joinText([parsed.pre, ...picked.map(k => parsed.words[k]), parsed.post])) === norm(q.a);
    mark(ok);
    result.replaceChildren(h("div", { class: "msg " + (ok ? "good" : "bad") }, ok ? "正解です。" : "違います。並べ直すか、答えを見てください。"), ok ? answer() : "");
    head.replaceChildren(h("b", {}, (i + 1) + ".　"), q.ja, status());
  };
  const show = () => { if (!record()?.ok || record().day !== today()) mark(false); result.replaceChildren(answer()); head.replaceChildren(h("b", {}, (i + 1) + ".　"), q.ja, status()); };
  draw();
  box.append(head, line, pool, h("div", { class: "row" }, button("答え合わせ", check, true), button("やり直す", () => { picked = []; result.replaceChildren(); draw(); }), button("答えを見る", show)), result);
  return box;
}

// ---------- 項目 ----------
function renderBlocks(lesson) {
  const out = [];
  let list = null; // 続く例文は1つの並びにまとめる
  const flush = () => { list = null; };
  lesson.blocks.forEach((b, i) => {
    if (b.k === "ex") {
      if (!list) { list = h("ul", { class: "ex" }); out.push(list); }
      list.append(h("li", {}, h("span", {}, english(b.en)), b.ja ? h("span", { class: "ja" }, b.ja) : "", acts(b.en, b.ja || "")));
      return;
    }
    if (b.k === "note" && list) { list.lastChild?.append(h("span", { class: "ja note-line" }, "→ " + b.t)); return; }
    flush();
    if (b.k === "idiom") out.push(h("h3", { class: "idiom", id: "i" + i }, english(b.en), h("span", { class: "mean" }, b.ja)));
    else if (b.k === "h") out.push(h("h3", { class: "topic" }, b.t));
    else if (b.k === "note") out.push(h("p", { class: "sub" }, "→ " + b.t));
    else out.push(h("p", {}, b.t));
  });
  return out;
}

function showLesson(no) {
  const k = lessons.findIndex(l => l.no === no);
  if (k < 0) return showHome();
  const lesson = lessons[k], prev = lessons[k - 1], next = lessons[k + 1];
  here = { href: "#/" + no, label: mustName(lesson) };
  document.title = lesson.title + "｜" + about.name;
  const idioms = idiomsOf(lesson);
  const finish = () => { state.read[no] = today(); save(); location.hash = next ? "#/" + next.no : "#/"; };
  view.replaceChildren(
    h("p", { class: "sub" }, "Must " + two(no) + "　", h("button", { type: "button", class: "link", onclick: () => openOriginal("idioms", lesson.page) }, "原本を開く（p." + lesson.page + "–" + lesson.end + "）")),
    h("h1", {}, lesson.title), lesson.sub ? h("p", { class: "lead" }, lesson.sub) : "",
    idioms.length ? h("ul", { class: "idiom-list" }, idioms.map(b => h("li", {}, h("a", { href: "#/" + no, "data-jump": "i" + lesson.blocks.indexOf(b) }, english(b.en)), "　", b.ja))) : "",
    h("article", { class: "paper idioms" }, renderBlocks(lesson)),
    lesson.review.length ? h("section", {}, h("h2", { id: "review" }, "復習問題"), h("p", { class: "sub" }, "語句を押して、正しい順に並べます。並べた語句を押すと、元に戻ります。"),
      lesson.review.map((q, i) => renderQuiz(lesson, q, i))) : "",
    h("div", { class: "readBox" }, h("span", {}, state.read[no] ? "読み終えた日：" + state.read[no] : "読み終えたら印を付けます。"), button(next ? "読み終えた（次の項目へ）" : "読み終えた（目次へ）", finish, true)),
    h("div", { class: "foot" }, prev ? h("a", { href: "#/" + prev.no }, "‹ " + mustName(prev)) : h("span"), next ? h("a", { href: "#/" + next.no }, mustName(next) + " ›") : h("span")));
}
view.addEventListener("click", e => { // 熟語の一覧から、その説明へ
  const a = e.target.closest("[data-jump]");
  if (!a) return;
  e.preventDefault();
  document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" });
});

// ---------- 目次 ----------
const quizDone = l => l.review.filter((_, i) => state.quiz[quizKey(l.no, i)]?.ok).length;
function showHome() {
  document.title = about.name;
  const misses = missed();
  const row = l => h("li", {}, h("div", {}, h("a", { class: "title", href: "#/" + l.no }, (state.read[l.no] ? "✓ " : "") + mustName(l)),
    h("div", { class: "sub" }, [l.sub, idiomsOf(l).length ? "熟語 " + idiomsOf(l).length : "", l.review.length ? "復習問題 " + quizDone(l) + " / " + l.review.length : ""].filter(Boolean).join("　"))));
  const read = Object.keys(state.read).length;
  view.replaceChildren(h("h1", {}, about.name),
    h("p", {}, "本の説明・例文・復習問題をそのまま読めます。例文は「聞く」で読み上げ、「記憶」で覚えたいフレーズに入れられます。"),
    misses.length ? h("div", { class: "due" }, h("p", {}, h("strong", {}, "間違えた復習問題が" + misses.length + "問あります")), h("p", {}, h("a", { class: "btn primary", href: "#/review" }, "解き直す"))) : "",
    ...chapters.map(([name, from, to]) => {
      const group = lessons.filter(l => l.no >= from && l.no <= to), done = group.filter(l => state.read[l.no]).length;
      return h("details", { class: "chapter", open: (done > 0 && done < group.length) || (!read && from === 1) },
        h("summary", {}, h("strong", {}, name), h("span", { class: "sub" }, "　" + done + " / " + group.length + " 項目")), h("ul", { class: "list" }, group.map(row)));
    }),
    h("p", { class: "sub", style: "margin-top:36px" }, "記録はこの端末に保存され、「同期する」でほかの端末と共有できます。本文は原本の文字を読み取ったものです。おかしなところは「原本を開く」で確かめられます。"));
}

// ---------- 熟語の一覧 ----------
function showIdioms(query = "") {
  document.title = "熟語の一覧｜" + about.name;
  const all = lessons.flatMap(l => l.blocks.map((b, i) => b.k === "idiom" ? { l, b, i } : null).filter(Boolean));
  const input = h("input", { type: "search", placeholder: "英語か日本語で絞り込む", value: query, "aria-label": "熟語を絞り込む" });
  const list = h("ul", { class: "list" }), count = h("p", { class: "sub" });
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const hits = q ? all.filter(x => (x.b.en + " " + x.b.ja).toLowerCase().includes(q)) : all;
    count.textContent = hits.length + " 件";
    list.replaceChildren(...hits.map(x => h("li", {}, h("div", {}, h("a", { class: "title", href: "#/" + x.l.no + "/i" + x.i }, english(x.b.en)), h("div", {}, x.b.ja), h("div", { class: "sub" }, mustName(x.l))))));
  };
  input.addEventListener("input", () => { history.replaceState(null, "", "#/idioms/" + encodeURIComponent(input.value)); draw(); });
  draw();
  view.replaceChildren(h("h1", {}, "熟語の一覧"), input, count, list);
}

// ---------- 間違えた問題 ----------
const missed = () => lessons.flatMap(l => l.review.map((q, i) => ({ l, q, i }))).filter(x => state.quiz[quizKey(x.l.no, x.i)]?.ok === false);
function showMissed() {
  document.title = "間違えた問題｜" + about.name;
  const list = missed();
  here = { href: "#/review", label: "間違えた問題" };
  view.replaceChildren(h("h1", {}, "間違えた復習問題"),
    list.length ? h("p", {}, "正解すると、この一覧から消えます。") : h("p", {}, "いま間違えたままの問題はありません。"),
    ...list.map(x => h("div", {}, h("p", { class: "sub", style: "margin:22px 0 0" }, h("a", { href: "#/" + x.l.no }, mustName(x.l))), renderQuiz(x.l, x.q, x.i))));
}

function route() {
  hush();
  const [, a, b] = location.hash.split("/");
  markTab(a === "idioms" ? 1 : a === "review" ? 2 : 0);
  setSummary(a === "idioms" ? "熟語の一覧" : a === "review" ? "間違えた問題" : Number(a) ? "Must " + two(a) : `${lessons.length}項目のうち${Object.keys(state.read).length}項目を読んだ`);
  here = null;
  if (a === "idioms") showIdioms(decodeURIComponent(b || ""));
  else if (a === "review") showMissed();
  else if (Number(a)) showLesson(Number(a));
  else showHome();
  if (showPhrase(b)) return;
  const spot = /^i\d+$/.test(b || "") && document.getElementById(b);
  if (spot) spot.scrollIntoView({ block: "start" }); else scrollTo(0, 0);
}
setupShell({ tabs: [["目次", "#/"], ["熟語", "#/idioms"], ["間違えた問題", "#/review"]], ready: !!data, place: () => here });
if (data) {
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) { load(); if (!/^#\/\d/.test(location.hash)) route(); } });
  addEventListener("books-synced", () => { load(); if (!/^#\/\d/.test(location.hash)) route(); });
  addEventListener("hashchange", () => { route(); view.focus({ preventScroll: true }); });
  route();
}
