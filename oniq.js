// 英文法の鬼1000問の画面。問題・解説は、取り込んだデータ（oni.json の oniq）から読む
//   1つの Must に、4択（choice）と下線部の誤り指摘（error）が5問、並べ替えの復習問題（review）が5問ある
import { loadSet } from "./data.js";
import { setupOriginal } from "./original.js";
import { setupShell, setSummary, markTab } from "./shell.js";
import { actButtons, hush } from "./speech.js";
import { showPhrase } from "./phrases.js";

const data = (await loadSet("oni"))?.oniq;
const { lessons = [], chapters = [], about = { name: "英文法の鬼1000問" } } = data || {};
const KEY = "oniq-lab-v1"; // q: { 問題番号: { ok, misses, day } }
const openOriginal = setupOriginal();
const view = document.getElementById("view");

let state = { q: {} };
const load = () => { try { state = { q: {}, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* 壊れた記録は読まない */ } };
load();
const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); dispatchEvent(new Event("books-changed")); };
const today = () => new Date().toLocaleDateString("sv-SE");
const mark = (no, ok) => { const was = state.q[no]; state.q[no] = { ok, misses: (was?.misses || 0) + (ok ? 0 : 1), day: today() }; save(); };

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
// 解説の **太字** を太字に、原本で四角に囲まれた記号（データでは [A]・[人] など）を四角で囲む。英語の小文字が入った [ ] は、文の区切りなのでそのまま
const boxed = s => s.split(/\[([^\[\]a-z]*[^\[\]a-z\s][^\[\]a-z]*)\]/).map((t, i) => i % 2 && t.length <= 12 ? h("span", { class: "box" }, t) : i % 2 ? "[" + t + "]" : t);
const rich = text => String(text).split(/\*\*(.+?)\*\*/).flatMap((s, i) => i % 2 ? [h("b", {}, boxed(s))] : boxed(s));
const para = (text, cls) => h("p", { class: cls }, rich(text));
const allQs = l => [...l.questions.map(q => ({ ...q, kind: q.type })), ...l.review.map(q => ({ ...q, kind: "order" }))];
const status = no => { const r = state.q[no]; return r ? h("span", { class: "sub" }, r.ok ? "　前回：○" : "　前回：×（" + r.misses + "回）") : ""; };
const BLANK = /\(\s*\)/g;

// ---------- 答えたあとに出す解説（3つの形で共通） ----------
function answerBox(q, full) {
  return h("div", { class: "explain" },
    full ? h("p", { class: "answer" }, english(full), " ", acts(full, q.tr)) : "",
    q.tr ? h("p", { class: "ja" }, q.tr) : "",
    ...(q.ex || []).map(t => para(t)),
    q.eg?.length ? h("ul", { class: "ex" }, q.eg.map(e => h("li", {}, h("span", {}, english(e.en)), e.ja ? h("span", { class: "ja" }, e.ja) : "", acts(e.en, e.ja || "")))) : "",
    ...(q.figs || []).map(t => h("p", { class: "sub fig" }, "図：" + t)),
    q.note ? para(q.note, "sub") : "",
    q.refs?.length ? h("p", { class: "sub" }, "参照：" + q.refs.join("、")) : "");
}
// 1問の枠。head: 番号・指示・前回の結果 / body: 答える部分 / result: 答えたあと
function frame(q, body, result) {
  const head = h("p", { class: "q-head" });
  const drawHead = () => head.replaceChildren(h("b", {}, q.no + ".　"), h("span", { class: "sub" }, q.ins), status(q.no));
  drawHead();
  const box = h("div", { class: "item quiz oniq", id: "q" + q.no }, head, q.ja ? h("p", { class: "ja" }, q.ja) : "", ...body, result);
  return { box, drawHead };
}

// 4択：( ) に入るものを選ぶ。( ) が1つなら、正解を入れた英文を見せる
function renderChoice(q) {
  const result = h("div"), keys = Object.keys(q.choices).sort();
  const blanks = (q.stem.match(BLANK) || []).length;
  const full = blanks === 1 ? q.stem.replace(BLANK, q.choices[q.answer]).replace(/\s+([.,!?])/g, "$1") : "";
  const opts = keys.map(k => h("button", { type: "button", class: "option", onclick: () => pick(k) }, h("span", { class: "mark" }, k + "."), english(q.choices[k])));
  const { box, drawHead } = frame(q, [h("p", { class: "stem", lang: "en" }, q.stem), h("div", {}, opts)], result);
  function pick(k) {
    const ok = k === q.answer;
    mark(q.no, ok); drawHead();
    opts.forEach((b, i) => { b.disabled = true; const m = b.firstChild; if (keys[i] === q.answer) { m.className = "mark good"; b.classList.add("good"); } else if (keys[i] === k) { m.className = "mark bad"; b.classList.add("bad"); } });
    result.replaceChildren(h("div", { class: "msg " + (ok ? "good" : "bad") }, ok ? "正解です。" : "違います。正解は " + q.answer + "."), answerBox(q, full),
      h("div", { class: "row" }, button("もう一度解く", () => { box.replaceWith(renderQuestion(q)); })));
  }
  return box;
}

// 誤り指摘：問題文の [番号:語句] が下線部。押して選ぶ
function renderError(q) {
  const result = h("div"), marks = [];
  const line = h("p", { class: "stem", lang: "en" }, q.stem.split(/\[(\d):([^\]]*)\]/).map((s, i, a) => {
    if (i % 3 === 0) return s;
    if (i % 3 === 2) return null;
    const b = h("button", { type: "button", class: "under", onclick: () => pick(s) }, h("sup", {}, s), a[i + 1]);
    marks.push([s, b]); return b;
  }).filter(x => x != null));
  const rep = q.rep ?? q.fix; // rep: 直し方の欄から取り出した、下線部に入れる語句（削除なら空）
  const fixed = rep != null ? q.stem.replace(/\[(\d):([^\]]*)\]/g, (_, n, t) => n === q.answer ? rep : t).replace(/\s+/g, " ").replace(/ ([.,?!])/g, "$1").trim() : "";
  const { box, drawHead } = frame(q, [line, h("p", { class: "sub" }, "不自然な下線部を押します。")], result);
  function pick(n) {
    const ok = n === q.answer;
    mark(q.no, ok); drawHead();
    for (const [k, b] of marks) { b.disabled = true; if (k === q.answer) b.classList.add("good"); else if (k === n) b.classList.add("bad"); }
    result.replaceChildren(h("div", { class: "msg " + (ok ? "good" : "bad") }, (ok ? "正解です。" : "違います。正解は " + q.answer + ".") + (q.fix ? "　→ " + q.fix : "")), answerBox(q, fixed),
      h("div", { class: "row" }, button("もう一度解く", () => { box.replaceWith(renderQuestion(q)); })));
  }
  return box;
}

// 並べ替え：語句を押して順に並べる。extra があれば、使わない語句が混じっている
const norm = s => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
const joinText = parts => parts.filter(Boolean).join(" ").replace(/\s+([.,!?;:])/g, "$1");
function renderOrder(q) {
  const result = h("div"), pre = q.before.replace(/\s*[(（]\s*$/, ""), post = q.after.replace(/^\s*[)）]\s*/, "");
  const need = q.words.length - (q.extra || 0);
  let picked = [];
  const line = h("p", { class: "built", lang: "en" }), pool = h("div", { class: "chips" });
  const draw = () => {
    const used = new Set(picked);
    line.replaceChildren(...(pre ? [english(pre), " "] : []),
      ...picked.map((w, k) => h("button", { type: "button", class: "chip on", onclick: () => { picked.splice(k, 1); draw(); } }, q.words[w])),
      picked.length < need ? h("span", { class: "blank" }, "　") : "",
      ...(post ? [" ", english(post)] : []));
    pool.replaceChildren(...q.words.map((w, k) => h("button", { type: "button", class: "chip", disabled: used.has(k), onclick: () => { picked.push(k); draw(); } }, w)));
  };
  const hint = h("p", { class: "sub" }, "語句を押して、正しい順に並べます。" + (q.extra ? "使わない語句が" + q.extra + "つあります。" : ""));
  const { box, drawHead } = frame(q, [hint, line, pool], result);
  const done = ok => { result.replaceChildren(h("div", { class: "msg " + (ok ? "good" : "bad") }, ok ? "正解です。" : "違います。並べ直すか、答えを見てください。"), ok ? answerBox(q, q.answer) : ""); drawHead(); };
  const check = () => { const ok = norm(joinText([pre, ...picked.map(k => q.words[k]), post])) === norm(q.answer); mark(q.no, ok); done(ok); };
  const show = () => { if (!state.q[q.no]?.ok || state.q[q.no].day !== today()) mark(q.no, false); drawHead(); result.replaceChildren(answerBox(q, q.answer)); };
  draw();
  box.append(h("div", { class: "row" }, button("答え合わせ", check, true), button("やり直す", () => { picked = []; result.replaceChildren(); draw(); }), button("答えを見る", show)));
  box.append(result); // 結果は、ボタンの下に出す
  return box;
}
const renderQuestion = q => q.kind === "order" ? renderOrder(q) : q.kind === "error" ? renderError(q) : renderChoice(q);

// ---------- 項目 ----------
let here = null; // 「記憶」したときの場所
function showLesson(no) {
  const k = lessons.findIndex(l => l.no === no);
  if (k < 0) return showHome();
  const lesson = lessons[k], prev = lessons[k - 1], next = lessons[k + 1];
  here = { href: "#/" + no, label: mustName(lesson) };
  document.title = lesson.title + "｜" + about.name;
  const rel = [...lesson.related.grammar.map(n => /^\d+$/.test(n) ? h("a", { href: "grammar.html#/" + n }, "英文法の鬼100則 Must " + n) : h("a", { href: "grammar.html#/" }, "英文法の鬼100則 " + n)), // 章で示すところは目次へ
    ...lesson.related.idioms.map(n => h("a", { href: "idioms.html#/" + n }, "英熟語の鬼100則 Must " + n))];
  const col = lesson.column;
  view.replaceChildren(
    h("p", { class: "sub" }, "Must " + two(no) + "　", h("button", { type: "button", class: "link", onclick: () => openOriginal("oniq", lesson.page) }, "原本を開く（p." + lesson.page + "–" + lesson.end + "）")),
    h("h1", {}, lesson.title), lesson.sub ? h("p", { class: "lead" }, lesson.sub) : "",
    rel.length ? h("p", { class: "sub" }, "関連：", ...rel.flatMap((a, i) => [i ? "、" : null, a])) : "",
    lesson.intro.length || lesson.points.length ? h("details", { class: "answer-box", open: true }, h("summary", {}, "この項目の要点"),
      ...lesson.intro.map(t => para(t)), lesson.points.length ? h("ul", { class: "related" }, lesson.points.map(t => h("li", {}, rich(t)))) : "") : "",
    lesson.questions.length ? h("section", {}, h("h2", {}, "問題"), lesson.questions.map(q => renderQuestion({ ...q, kind: q.type }))) : "",
    lesson.review.length ? h("section", {}, h("h2", { id: "review" }, "復習問題"), lesson.review.map(q => renderQuestion({ ...q, kind: "order" }))) : "",
    col ? h("details", { class: "answer-box" }, h("summary", {}, "コラム　" + (col.title || "")), ...(col.body || []).map(t => para(t))) : "",
    h("div", { class: "foot" }, prev ? h("a", { href: "#/" + prev.no }, "‹ " + mustName(prev)) : h("span"), next ? h("a", { href: "#/" + next.no }, mustName(next) + " ›") : h("span")));
}

// ---------- 目次 ----------
const doneOf = l => allQs(l).filter(q => state.q[q.no]?.ok).length;
function showHome() {
  document.title = about.name;
  const misses = missed(), total = lessons.reduce((n, l) => n + allQs(l).length, 0), right = lessons.reduce((n, l) => n + doneOf(l), 0);
  const row = l => h("li", {}, h("div", {}, h("a", { class: "title", href: "#/" + l.no }, (doneOf(l) === allQs(l).length ? "✓ " : "") + mustName(l)),
    h("div", { class: "sub" }, [l.sub, "正解 " + doneOf(l) + " / " + allQs(l).length].filter(Boolean).join("　"))));
  view.replaceChildren(h("h1", {}, about.name),
    h("p", {}, "1000問を、本の解説つきで解けます。" + total + "問のうち " + right + "問に正解しています。"),
    misses.length ? h("div", { class: "due" }, h("p", {}, h("strong", {}, "間違えた問題が" + misses.length + "問あります")), h("p", {}, h("a", { class: "btn primary", href: "#/review" }, "解き直す"))) : "",
    ...chapters.map(([name, from, to]) => {
      const group = lessons.filter(l => l.no >= from && l.no <= to), started = group.some(l => allQs(l).some(q => state.q[q.no]));
      return h("details", { class: "chapter", open: started || (!right && from === 1) },
        h("summary", {}, h("strong", {}, name), h("span", { class: "sub" }, "　Must " + from + "〜" + to)), h("ul", { class: "list" }, group.map(row)));
    }),
    h("p", { class: "sub", style: "margin-top:36px" }, "記録はこの端末に保存され、「同期する」でほかの端末と共有できます。本文は原本の文字を読み取ったものです。おかしなところは「原本を開く」で確かめられます。"));
}

// ---------- 間違えた問題 ----------
const missed = () => lessons.flatMap(l => allQs(l).map(q => ({ l, q }))).filter(x => state.q[x.q.no]?.ok === false);
function showMissed() {
  document.title = "間違えた問題｜" + about.name;
  const list = missed();
  here = { href: "#/review", label: "間違えた問題" };
  view.replaceChildren(h("h1", {}, "間違えた問題"),
    list.length ? h("p", {}, "正解すると、次にこの画面を開いたときに一覧から消えます。") : h("p", {}, "いま間違えたままの問題はありません。"),
    ...list.map(x => h("div", {}, h("p", { class: "sub", style: "margin:22px 0 0" }, h("a", { href: "#/" + x.l.no }, mustName(x.l))), renderQuestion(x.q))));
}

function route() {
  hush();
  const [, a, b] = location.hash.split("/");
  markTab(a === "review" ? 1 : 0);
  setSummary(a === "review" ? "間違えた問題" : Number(a) ? "Must " + two(a) : "1000問のうち" + Object.values(state.q).filter(r => r.ok).length + "問に正解");
  here = null;
  if (a === "review") showMissed();
  else if (Number(a)) showLesson(Number(a));
  else showHome();
  if (showPhrase(b)) return;
  const spot = /^q\d+$/.test(b || "") && document.getElementById(b);
  if (spot) spot.scrollIntoView({ block: "start" }); else scrollTo(0, 0);
}
setupShell({ tabs: [["目次", "#/"], ["間違えた問題", "#/review"]], ready: !!data, place: () => here });
if (data) {
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) { load(); if (!/^#\/\d/.test(location.hash)) route(); } });
  addEventListener("books-synced", () => { load(); if (!/^#\/\d/.test(location.hash)) route(); });
  addEventListener("hashchange", () => { route(); view.focus({ preventScroll: true }); });
  route();
}
