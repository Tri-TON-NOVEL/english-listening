// 問題集（鬼シリーズ）の画面。問題は取り込んだデータ（oni.json）から読む
import { BOOK } from "./book.js";
import { loadSet } from "./data.js";
import { setupOriginal } from "./original.js";
import { setupShell, setSummary, markTab } from "./shell.js";
import { actButtons, hush } from "./speech.js";
import { showPhrase } from "./phrases.js";
import { comparePrompt, freePrompt } from "./ai.js";
import { taizenFor, taizenIndex } from "./taizen-links.js";

const data = (await loadSet("oni"))?.[BOOK];
const { lessons = [], bank = {}, tags = {}, refs = {}, tagRefs = {}, chapters = [], about = {} } = data || {};
const KEY = BOOK + "-lab-v1"; // 記録は本ごとに分ける
const INTERVALS = [1, 7, 30]; // 間違えた翌日、1週間後、1か月後
const openOriginal = setupOriginal();
const originalLink = (id, page, text) => h("button", { type: "button", class: "link", onclick: () => openOriginal(id, page) }, text);
const view = document.getElementById("view");

const EMPTY = () => ({ texts: {}, done: {}, items: {}, reviews: {}, checks: {}, log: {}, counted: {}, previous: {} });
let state = EMPTY();
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* 壊れた記録は読まない */ }
const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); dispatchEvent(new Event("books-changed")); };

const day = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return d.toLocaleDateString("sv-SE"); };
const showDay = text => { const [, m, d] = text.split("-"); return Number(m) + "月" + Number(d) + "日"; };

// ---------- 表示の部品 ----------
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

// **強調** と *英語* を要素に変える
function rich(text) {
  return text.split(/(\*\*.+?\*\*|\*.+?\*)/).filter(Boolean).map(part =>
    part.startsWith("**") ? h("strong", {}, ...rich(part.slice(2, -2)))
      : part.length > 2 && part.startsWith("*") ? h("span", { class: "en", lang: "en" }, part.slice(1, -1)) : part);
}
const paragraphs = text => text.split("\n\n").map(part => h("p", {}, rich(part)));
const english = text => h("span", { class: "en", lang: "en" }, text);

// 英文の横に付ける「聞く」「調べる」「記憶」。here は、記憶したフレーズから戻ってくる場所
let here = null;
function say(text, ja) {
  const box = h("span"); box.innerHTML = actButtons(text, ja);
  return box.firstChild;
}
const message = (kind, ...content) => h("div", { class: "msg " + kind }, ...content);
const button = (label, onclick, primary) => h("button", { type: "button", class: primary ? "primary" : null, onclick }, label);

// 教科書（総合英語Forest 6th）の関係する節。対応は教科書側の must / write に書いてある。教科書を取り込んでいなければ出さない。
const textbook = await loadSet("forest");
const sectionsFor = no => (textbook?.chapters || []).flatMap(c => c.sections.map(s => ({ ...s, href: c.id + "/" + s.id }))).filter(s => (BOOK === "grammar" ? s.must : s.write)?.some(([n]) => n === no));
const textbookLinks = no => {
  const list = sectionsFor(no);
  return list.length ? h("p", { class: "sub" }, "教科書で読む：", ...list.flatMap((s, i) => [i ? "、" : null, h("a", { href: "forest.html#/" + s.href }, s.short)])) : null;
};
// 真・英文法大全の関係する項目。対応は大全のデータに書いてある
const taizen = await taizenFor(BOOK);
const taizenIdx = await taizenIndex();
const taizenLinks = no => {
  const list = taizen(no);
  return list.length ? h("p", { class: "sub" }, "大全で読む：", ...list.flatMap((x, i) => [i ? "、" : null, h("a", { href: x.href }, (/^\d/.test(x.id) ? x.id + " " : "") + x.name.replace(/[[\]]/g, ""))])) : null;
};

// 題名とねらいに出てくる、大全のさくいんの語句
const taizenTerms = lesson => {
  const list = taizenIdx?.forText({ ja: lesson.title + " " + (lesson.goal || "") }, 4) || [];
  return list.length ? h("p", { class: "sub" }, "大全のさくいん：", ...list.flatMap((e, i) => [i ? "、" : null, e.t, " ", ...taizenIdx.pageLinks(e).flatMap((l, k) => [k ? " " : null, h("a", { href: l.href }, "p." + l.page)])])) : null;
};

const refLink = id => {
  const ref = refs[id];
  return originalLink(ref.book, ref.page, ref.name + " Must " + String(ref.no).padStart(2, "0") + "「" + ref.title + "」");
};
const more = tag => tagRefs[tag] ? h("p", { class: "more" }, "詳しく読む：", ...tagRefs[tag].flatMap((id, i) => [i ? "、" : null, refLink(id)])) : null;

// ---------- ChatGPTでの確認 ----------
// makePrompt は押した時点の英文から依頼文を作る。依頼文は解答例を含むので、折りたたんでおく。
function askChatGPT(label, makePrompt) {
  const status = h("span", { class: "sub", role: "status" });
  const text = h("textarea", { rows: 12, "aria-label": "ChatGPTへの依頼文", spellcheck: "false" });
  const detail = h("details", {}, h("summary", {}, "依頼文を見る・書き足す"), text);
  let made = "";
  const refresh = () => { const next = makePrompt(); if (text.value === made) text.value = next; made = next; };
  detail.addEventListener("toggle", () => { if (detail.open) refresh(); });
  const send = button(label, async () => {
    refresh();
    const link = h("a", { href: "https://chatgpt.com/", target: "_blank", rel: "noopener" }, "ChatGPTを開く");
    try {
      await navigator.clipboard.writeText(text.value);
      window.open("https://chatgpt.com/", "_blank", "noopener");
      status.replaceChildren("依頼文をコピーしました。ChatGPTに貼り付けて送ってください。開かないときは ", link);
    } catch {
      detail.open = true;
      text.select();
      status.replaceChildren("自動でコピーできませんでした。下の文をコピーして ", link);
    }
  });
  return h("div", { class: "ai" }, h("div", { class: "row" }, send, status), detail);
}

// ---------- 復習の予定 ----------
// 判定が厳しすぎたときのために、記録前の状態へ戻す関数を返す。
function recordMiss(tag) {
  if (!bank[tag]) return () => {};
  const old = state.reviews[tag] && { ...state.reviews[tag] };
  const count = (old?.misses ?? 0) + 1;
  const undo = () => {
    const current = state.reviews[tag];
    if (current?.misses > count) current.misses--; // 後で別の問題も間違えたので、予定は残す
    else if (old) state.reviews[tag] = old;
    else delete state.reviews[tag];
    save();
  };
  state.reviews[tag] = { stage: 0, due: day(INTERVALS[0]), next: old?.next ?? 0, misses: count };
  save();
  return undo;
}
function recordReview(tag, correct) {
  const review = state.reviews[tag];
  if (!review) return;
  review.next = (review.next + 1) % bank[tag].length;
  if (correct) {
    review.stage++;
    if (review.stage >= INTERVALS.length) delete state.reviews[tag];
    else review.due = day(INTERVALS[review.stage]);
  }
  save();
}

// ---------- 採点 ----------
const tidy = (text, comma) => {
  let value = text.normalize("NFKC").replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, " ").replace(/\bcan not\b/g, "cannot").replace(/\s+([.,!?])/g, "$1").trim();
  if (!comma) value = value.replace(/,/g, "");
  return value.replace(/[.!?]+$/, "").trim();
};
// 短縮形と、文頭の時の語は、どの問題でも書き方の違いとして認める（it's = it is、Last night, I ... = I ... last night）。
const LONG = [[/\bcan't\b|\bcannot\b/g, "cannot"], [/\bwon't\b/g, "will not"], [/n't\b/g, " not"], [/\b(i)'m\b/g, "$1 am"], [/\b(it|that|there|what|who|he|she|here)'s\b/g, "$1 is"], [/\b(you|we|they|who)'re\b/g, "$1 are"], [/\b(i|you|we|they)'ve\b/g, "$1 have"], [/\b(i|you|he|she|it|we|they|that|there)'ll\b/g, "$1 will"]];
const expand = value => LONG.reduce((now, [from, to]) => now.replace(from, to), value);
// 's は is か has、'd は would か had。どちらの読みでも試す。's の所有格は、開いても正解に一致しないので害がない。
const EITHER = [[/([a-z])'s\b/, "is", "has"], [/([a-z])'d\b/, "would", "had"]];
const split = value => EITHER.reduce((list, [from, ...words]) => {
  for (let i = 0; i < 3; i++) list = list.flatMap(one => from.test(one) ? words.map(word => one.replace(from, "$1 " + word)) : [one]);
  return list;
}, [value, value.replace(/([a-z])'ve\b/g, "$1 have")]);
const TIME = /^(yesterday|tomorrow|tonight|these days|nowadays|(?:last|next|this|every|each) (?:night|day|morning|evening|week|month|year)|on weekends|in the future|in recent years) ([^.]+)$/;
const spellings = (value, comma) => {
  const all = [value, ...split(value).map(expand)];
  if (!comma) for (const one of [...all]) if (TIME.test(one)) all.push(one.replace(TIME, "$2 $1"));
  return [...new Set(all)];
};
export function grade(item, text) {
  const value = tidy(text, item.comma);
  const same = spellings(value, item.comma);
  for (const rule of item.accept) {
    const { re, note } = typeof rule === "string" ? { re: rule } : rule;
    if (same.some(one => new RegExp(re).test(one))) return { result: "ok", note };
  }
  if (!value || (item.start && value === tidy(item.start, item.comma))) return { result: "same" };
  for (const [re, why] of item.diag) if (new RegExp(re).test(value)) return { result: "miss", why };
  return { result: "unknown" };
}

// 1問を描く。onMiss は最初の誤答で1回、onEnd(一度で正解したか) は終わったときに1回呼ぶ。
function renderItem(item, { topic = "", tag = item.tag, onMiss = () => {}, onEnd = () => {} }) {
  let missed = false, ended = false, undo, missedText;
  const miss = text => { if (!missed) { missed = true; missedText = text; undo = onMiss(); } };
  // 取り消せるのは、いまの英文で付いた間違いだけ。前の英文での間違いは残す。
  const forgive = text => { if (missed && missedText === text) { missed = false; undo?.(); } };
  const end = () => { if (!ended) { ended = true; onEnd(!missed); } };
  const box = h("section", { class: "item" });
  const out = h("div", { role: "status" });

  if (item.kind === "choice") {
    box.append(h("p", {}, rich(item.prompt)));
    for (const option of item.options) {
      const label = /[A-Za-z]/.test(option.t) ? english(option.t) : option.t;
      const control = h("button", { type: "button", class: "option", onclick: () => {
        if (ended) return;
        control.disabled = true;
        if (!option.ok) miss();
        out.replaceChildren(message(option.ok ? "good" : "bad", h("strong", {}, option.ok ? "正解　" : "違います　"), rich(option.why), option.ok ? null : more(tag)));
        if (option.ok) { box.querySelectorAll(".option").forEach(b => { b.disabled = b !== control; }); end(); }
      } }, label);
      box.append(control);
    }
    box.append(out);
    return box;
  }

  if (item.kind === "order") {
    // 毎回同じ、正解とは異なる並びから始める
    let order = item.lines.map((_, i) => i).sort((a, b) => (a * 3 + 2) % 5 - (b * 3 + 2) % 5);
    const list = h("ol", { class: "order" });
    const draw = wrong => {
      list.replaceChildren(...order.map((line, i) => h("li", { class: i === wrong ? "wrong" : null }, english(item.lines[line]),
        h("button", { type: "button", "aria-label": "上へ", disabled: ended || i === 0, onclick: () => move(i, -1) }, "↑"),
        h("button", { type: "button", "aria-label": "下へ", disabled: ended || i === order.length - 1, onclick: () => move(i, 1) }, "↓"))));
    };
    const move = (i, by) => {
      [order[i], order[i + by]] = [order[i + by], order[i]];
      draw();
      list.children[i + by].querySelectorAll("button")[by < 0 ? 0 : 1].focus();
    };
    const check = button("答え合わせ", () => {
      const wrong = order.findIndex((line, i) => line !== i);
      if (wrong === -1) {
        end(); check.disabled = true; draw();
        out.replaceChildren(message("good", h("strong", {}, "正解　"), "つながりの手がかりは次のとおりです。", h("ol", {}, item.whys.map(why => h("li", {}, rich(why))))));
      } else {
        miss(); draw(wrong);
        out.replaceChildren(message("bad", h("strong", {}, (wrong + 1) + "番目から違います　"), rich(item.whys[wrong])));
      }
    }, true);
    draw();
    box.append(h("p", {}, rich(item.prompt)), list, h("div", { class: "row" }, check), out);
    return box;
  }

  const input = h("input", { type: "text", lang: "en", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "英文" });
  input.value = item.start;
  input.oninput = () => { verdict.hidden = true; }; // 書き換えたら、答え合わせからやり直す
  const finish = () => { input.readOnly = true; actions.hidden = true; end(); };
  const ai = h("div", { hidden: true }, askChatGPT("ChatGPTに確認する", () => comparePrompt({
    topic, ja: item.ja, start: item.start.trim(), mine: input.value, models: [item.model], focus: tags[tag]
  })));
  // ChatGPTか解答例で確かめた結果を、学習者が決める
  let revealed = false;
  const verdict = h("div", { hidden: true }, h("p", { class: "sub" }, "ChatGPTや解答例で確かめたら、結果を選んでください。"), h("div", { class: "row" },
    button("合っていた", () => {
      forgive(input.value);
      verdict.hidden = true;
      out.replaceChildren(message("good", h("strong", {}, "正解にしました　"), "解答例：", english(item.model), say(item.model, item.ja)));
      finish();
    }),
    button("間違えていた", () => {
      miss(input.value);
      verdict.hidden = true;
      if (revealed) { out.append(message("mid", "間違いとして記録しました。復習で、別の文に挑戦しましょう。")); finish(); }
      else { out.replaceChildren(message("bad", "間違いとして記録しました。指摘をもとに、もう一度書き直してください。")); input.focus(); }
    })));
  const reveal = h("button", { type: "button", hidden: true, onclick: () => {
    revealed = true;
    actions.hidden = true;
    input.readOnly = true;
    ai.hidden = verdict.hidden = !input.value.trim() || input.value.trim() === item.start.trim();
    out.replaceChildren(message("mid", h("p", {}, "解答例：", english(item.model), say(item.model, item.ja)), h("p", {}, "これは一例です。違う書き方でも、正しいことがあります。")));
    if (verdict.hidden) { miss(); finish(); }
  } }, "解答例を見る");
  const form = h("form", { onsubmit: event => {
    event.preventDefault();
    if (input.readOnly) return;
    const { result, why, note } = grade(item, input.value);
    ai.hidden = result === "same";
    verdict.hidden = result === "same" || result === "ok";
    if (result === "ok") {
      out.replaceChildren(message("good", h("strong", {}, "正解　"), rich(note || item.after || ""), h("div", {}, "解答例：", english(item.model), say(item.model, item.ja))));
      finish();
      return;
    }
    reveal.hidden = false;
    if (result === "miss") { miss(input.value); out.replaceChildren(message("bad", h("strong", {}, "もう一歩　"), rich(why), more(tag))); }
    else if (result === "same") {
      if (item.start && input.value.trim()) miss(input.value);
      out.replaceChildren(message("bad", item.start && input.value.trim() ? "この文には直すところがあります。" : "英文を入力してください。"));
    } else out.replaceChildren(message("mid", "用意した答えとは違う書き方です。**間違いとは限りません。**ChatGPTに確認するか、解答例と見比べてください。".split("**").map((part, i) => i % 2 ? h("strong", {}, part) : part)));
  } });
  const actions = h("div", { class: "row" }, h("button", { class: "primary" }, "答え合わせ"), reveal);
  form.append(input, actions);
  box.append(h("p", {}, item.ja), form, out, ai, verdict);
  return box;
}

// ---------- 自由作文の表記チェック ----------
const words = text => (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
export function lint(text) {
  const found = [];
  const plain = text.replace(/[’‘]/g, "'");
  const mass = plain.match(/\b(softwares|informations|advices|furnitures|equipments|homeworks|knowledges)\b/i);
  if (mass) found.push("*" + mass[0] + "*：数えられない名詞なので *-s* は付きません。");
  for (const sentence of plain.split(/(?<=[.!?])\s+/)) if (/^because\b(?! of\b)[^,]*$/i.test(sentence.trim())) found.push("*" + sentence.trim() + "*：*Because ...* だけの文かもしれません。前の文につなげるか、カンマの後に主張を続けます。");
  if (/\bbecause of (it|he|she|they|we|i|you) (is|was|are|were|am|has|have|had|can|will|do|does|did)\b/i.test(plain)) found.push("*because of* の後ろに主語と動詞が続いています。*because* に直します。");
  if (/\blead(s|ing)? to (raise|cause|happen|become|increase the|make|get)\b/i.test(plain)) found.push("*lead to* の後ろは名詞です。動詞の原形は置けません。");
  if (/\bprevent(s|ed)? (\w+ ){1,3}to \w+/i.test(plain)) found.push("*prevent 人 from -ing* の形か確かめてください。");
  const extra = plain.match(/\b(discuss(?:ed|es|ing)? about|married with|(?:attend(?:ed|s)?|reach(?:ed|es)?|visit(?:ed|s)?) to (?:the|a|an|my|our)\b)/i);
  if (extra) found.push("*" + extra[0] + "*：この意味なら、動詞の後ろに前置詞は要りません。");
  const state = plain.match(/\b(?:am|is|are|'m|'s|'re) (knowing|belonging|owning|wanting|needing|believing)\b/i);
  if (state) found.push("*" + state[1] + "*：続いている状態を表すなら、進行形ではなく現在形にします。");
  if (/\bI(?: am|'m) (?:difficult|convenient|necessary|impossible)\b/i.test(plain)) found.push("*I am difficult / convenient ...*：難しい・都合がよいのは「私」ですか？主語を確かめてください。");
  if (/\b(?:because|but), /i.test(plain)) found.push("*because* や *but* の直後にカンマがあります。前後に挟んだ語句がなければ、取ります。");
  if (/(^|\s)i(\s|'|$)/.test(plain)) found.push("「私」の *I* は、いつも大文字です。");
  if (/(^|[.!?]\s+)[a-z]/.test(plain.trim())) found.push("文の始まりが小文字になっています。");
  if (plain.trim() && !/[.!?]["')]?$/.test(plain.trim())) found.push("最後にピリオドがありません。");
  return found;
}

const textKey = (no, i) => no + "-" + i;
const ownIndex = lesson => lesson.steps.findIndex(step => step.type === "own");
const ownText = no => { const lesson = lessons.find(item => item.no === no); const key = textKey(no, ownIndex(lesson)); return state.texts[key]?.trim() ? state.texts[key] : state.previous[key] || ""; };

// ---------- 取り組んだ回数 ----------
// 項目の全段階を終えると「1回」と数え、日時を state.log に残す。state.counted は、今の回をもう数えたかどうか。
const stamp = t => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const short = t => { const d = new Date(t); return (d.getFullYear() === new Date().getFullYear() ? "" : d.getFullYear() + "/") + (d.getMonth() + 1) + "/" + d.getDate(); };
const timesOf = no => state.log[no] || [];
const stepsDone = lesson => lesson.steps.filter((_, i) => state.done[textKey(lesson.no, i)]).length;
const countedNow = no => timesOf(no).includes(state.counted[no]);
function addRound(no) {
  const time = Date.now();
  state.log[no] = [...timesOf(no), time]; state.counted[no] = time; save();
}
function dropRounds(no, match) {
  const rest = timesOf(no).filter(t => !match(t));
  if (rest.length) state.log[no] = rest; else delete state.log[no];
}
const filled = text => typeof text === "string" ? text.trim() : text && Object.values(text).some(v => v?.trim());
// 段階の✓を外し、答えを書く欄を空にする。書いた文は消さず、「前回書いた文」に移す。
function restart(lesson) {
  lesson.steps.forEach((_, i) => {
    const key = textKey(lesson.no, i);
    delete state.done[key];
    if (filled(state.texts[key])) state.previous[key] = state.texts[key];
    delete state.texts[key];
    for (const id of Object.keys(state.checks)) if (id.startsWith(key + "-")) delete state.checks[id];
  });
  delete state.counted[lesson.no];
}
function wipe(lesson) {
  restart(lesson); delete state.log[lesson.no];
  for (const id of Object.keys(state.items)) if (id.startsWith(lesson.no + "-")) delete state.items[id];
}
function previousText(step, key) {
  const old = state.previous[key];
  if (!filled(old)) return null;
  const lines = typeof old === "string" ? [old] : step.fields.map(([id, name]) => name + "：" + (old[id]?.trim() || "―"));
  return h("details", {}, h("summary", {}, "前回書いた文を見る"), lines.map(line => h("p", { class: "mine" + (typeof old === "string" ? " en" : ""), lang: typeof old === "string" ? "en" : null }, line)));
}
function drawRounds(box, lesson) {
  const times = timesOf(lesson.no), mine = countedNow(lesson.no), all = stepsDone(lesson) === lesson.steps.length;
  const act = f => () => { f(); save(); drawRounds(box, lesson); box.querySelector("button").focus({ preventScroll: true }); };
  box.replaceChildren(h("p", { role: "status" }, h("b", {}, times.length ? "この項目に" + times.length + "回取り組みました" : "この項目は、まだ取り組んだ記録がありません"),
    h("span", { class: "sub" }, mine ? "今回の分も記録しました" : times.length ? "前回 " + stamp(times.at(-1)) : "全部の段階を終えると、自動で記録されます")),
    h("div", {}, mine ? button("今回を取り消す", act(() => { dropRounds(lesson.no, t => t === state.counted[lesson.no]); delete state.counted[lesson.no]; })) : button("1回取り組んだと記録する", act(() => addRound(lesson.no))),
      all || mine ? button("もう一度最初から解く", () => { restart(lesson); save(); if (location.hash === "#/" + lesson.no + "/0") route(); else location.hash = "#/" + lesson.no + "/0"; }) : null,
      h("a", { href: "#/history" }, "履歴を見る")));
}

// ---------- 履歴の画面 ----------
let undoState = null; // 消す直前の記録。履歴の画面を離れるまで「元に戻す」で戻せる
const openParts = new Set();
function showHistory() {
  document.title = "取り組んだ履歴｜" + about.name;
  const total = lessons.reduce((n, l) => n + timesOf(l.no).length, 0);
  const touched = l => timesOf(l.no).length || stepsDone(l);
  const any = lessons.some(touched) || Object.keys(state.reviews).length;
  const change = f => () => { const before = JSON.stringify(state); f(); undoState = before; save(); showHistory(); view.querySelector(".undo button").focus({ preventScroll: true }); };
  const ask = (text, f) => { const run = change(f); return () => { if (confirm(text + "\n書いた英文は、「前回書いた文」として残ります。")) run(); }; };
  const part = (id, props, ...children) => h("details", { ...props, open: openParts.has(id), ontoggle: e => { if (e.target === e.currentTarget) e.target.open ? openParts.add(id) : openParts.delete(id); } }, ...children);
  const row = lesson => {
    const no = lesson.no, times = timesOf(no), done = stepsDone(lesson);
    return h("li", {}, h("div", {}, h("a", { href: "#/" + no + "/0" }, "Must " + String(no).padStart(2, "0") + "　" + lesson.title),
      h("span", { class: "sub" }, (times.length ? times.length + "回・前回 " + short(times.at(-1)) : "まだ終えていない") + (done && done < lesson.steps.length ? "　途中 " + done + " / " + lesson.steps.length + " 段階" : ""))),
      touched(lesson) ? part("item" + no, {}, h("summary", {}, "日時を見る・消す"),
        h("ul", {}, [...times].reverse().map(t => h("li", {}, h("span", {}, stamp(t)), h("button", { type: "button", "aria-label": stamp(t) + " の記録を消す", onclick: change(() => dropRounds(no, x => x === t)) }, "消す")))),
        button("この項目の履歴をすべて消す", change(() => wipe(lesson)))) : null);
  };
  view.replaceChildren(h("h1", {}, "取り組んだ履歴"),
    h("p", {}, total ? "これまでに、合わせて" + total + "回取り組みました。" : "まだ記録がありません。1つの項目の全部の段階を終えると、自動で記録されます。"),
    undoState ? h("p", { class: "undo", role: "status" }, "履歴を消しました。", button("元に戻す", () => { state = JSON.parse(undoState); undoState = null; save(); showHistory(); view.focus({ preventScroll: true }); })) : "",
    ...chapters.map(([name, from, to]) => {
      const group = lessons.filter(l => l.no >= from && l.no <= to), n = group.reduce((m, l) => m + timesOf(l.no).length, 0);
      return part("chapter" + from, { class: "histChapter" }, h("summary", {}, h("strong", {}, name), h("span", { class: "sub" }, "　" + group.length + "項目のうち" + group.filter(l => timesOf(l.no).length).length + "項目・合計" + n + "回")),
        group.some(touched) ? button("この章の履歴を消す", ask("「" + name + "」の回数と、段階の✓を、すべて消しますか？", () => group.forEach(wipe))) : null,
        h("ul", { class: "hist" }, group.map(row)));
    }),
    any ? h("div", {}, h("h2", {}, "すべて消す"), h("p", {}, "この本のすべての項目の回数・段階の✓と、「間違えたところ」の復習予定を消します。書いた英文は残ります。"),
      h("button", { type: "button", class: "danger", onclick: ask("この本の回数、段階の✓、復習予定を、すべて消しますか？", () => { lessons.forEach(wipe); state.reviews = {}; }) }, "履歴をすべて消す")) : "",
    h("p", { class: "sub", style: "margin-top:36px" }, "履歴はこの端末に、本ごとに分けて保存され、「同期する」でほかの端末と共有できます。項目や章の履歴を消すと、段階の✓も外れます。"));
}

// ---------- 学習の各段階 ----------
function renderStep(lesson, index, complete) {
  const step = lesson.steps[index];
  const key = textKey(lesson.no, index);
  const box = h("div", {});

  if (step.type === "write") {
    box.append(h("p", {}, rich(step.prompt)), h("div", { class: "source" }, step.en ? english(step.en) : step.ja));
    const area = h("textarea", { rows: 3, lang: "en", "aria-label": "自分の英文", spellcheck: "false" });
    area.value = state.texts[key] || "";
    area.oninput = () => { state.texts[key] = area.value; save(); complete(Boolean(area.value.trim())); };
    box.append(area, h("details", {}, h("summary", {}, "ヒントを見る"), h("p", {}, rich(step.help))), previousText(step, key) || "", h("p", { class: "sub" }, "間違えても記録には影響しません。調べずに、今の力で書いてください。"));
  }

  if (step.type === "compare") {
    const mine = state.texts[textKey(lesson.no, index - 1)];
    box.append(h("p", { class: "sub" }, "あなたの文"), h("div", { class: "source mine", lang: "en" }, mine?.trim() || "（まだ書いていません）"), h("p", {}, rich(step.lead)));
    for (const option of step.options) {
      const mark = h("span", { class: "mark " + ({ "✗": "bad", "△": "mid", "○": "good" })[option.mark] });
      const why = h("p", { class: "why", hidden: true }, rich(option.why), option.mark === "○" ? say(option.en, lesson.steps[index - 1]?.ja?.replace(/^例：/, "")) : null);
      box.append(h("button", { type: "button", class: "option", "data-spot": option.en, "aria-expanded": "false", onclick: event => {
        mark.textContent = option.mark; why.hidden = false;
        event.currentTarget.setAttribute("aria-expanded", "true");
        complete(true);
      } }, mark, english(option.en)), why);
    }
    if (mine?.trim()) {
      const task = lesson.steps[index - 1];
      const ask = task.ja && !task.ja.startsWith("例：") ? { ja: task.ja } : { task: task.prompt + (task.en ? "\n" + task.en : "") };
      box.append(h("h2", {}, "どれとも違うとき"), h("p", {}, "正しい書き方は、ここにあるものだけではありません。あなたの文をChatGPTに見てもらえます。"),
        askChatGPT("自分の文をChatGPTに確認する", () => comparePrompt({ topic: lesson.title, ...ask, mine, models: step.options.filter(option => option.mark === "○").map(option => option.en) })));
    }
  }

  if (step.type === "rule") {
    box.append(h("p", {}, rich(step.lead)), h("ol", { class: "rules" }, step.rows.map(row =>
      h("li", {}, h("b", {}, rich(row.q)), h("p", {}, rich(row.a)), h("p", {}, english(row.ex), say(row.ex))))), h("div", { class: "note" }, paragraphs(step.note)),
      h("h2", {}, "ほかの項目で詳しく"), h("ul", { class: "related" }, lesson.related.map(id => h("li", {}, refLink(id), h("div", { class: "sub" }, rich(lesson.whys?.[id] || refs[id].why))))));
    complete(true);
  }

  if (step.type === "drill") {
    box.append(h("p", {}, rich(step.lead)));
    let left = step.items.length;
    step.items.forEach((item, i) => {
      const id = key + "-" + i;
      const el = renderItem(item, {
        topic: lesson.title,
        onMiss: () => recordMiss(item.tag),
        onEnd: first => { state.items[id] = first ? "ok" : "miss"; save(); if (--left === 0) complete(true); }
      });
      const before = state.items[id];
      if (item.model) el.dataset.spot = item.model;
      el.prepend(h("p", { class: "sub" }, "問" + (i + 1) + (before ? "　前回：" + (before === "ok" ? "一度で正解" : "間違えた") : "")));
      box.append(el);
    });
  }

  if (step.type === "outline") {
    const memo = state.texts[key] ||= {};
    box.append(h("p", {}, rich(step.lead)), ...step.fields.map(([id, name, ask]) => {
      const input = h("input", { type: "text" });
      input.value = memo[id] || "";
      input.oninput = () => { memo[id] = input.value; save(); complete(step.fields.every(([f]) => memo[f]?.trim())); };
      return h("label", { class: "field" }, name, h("small", {}, ask), input);
    }), previousText(step, key) || "");
  }

  if (step.type === "own") {
    box.append(h("p", {}, rich(step.prompt)));
    const area = h("textarea", { rows: step.words ? 9 : 4, lang: "en", "aria-label": "自分の英文", spellcheck: "false" });
    area.value = state.texts[key] || "";
    const count = h("span", { class: "sub" });
    const out = h("div", { role: "status" });
    const models = h("details", { hidden: true }, h("summary", {}, "参考例を見る"),
      h("p", { class: "sub" }, "基本"), h("p", {}, english(step.basic), say(step.basic)), h("p", { class: "sub" }, "発展"), h("p", {}, english(step.advanced), say(step.advanced)));
    const update = () => {
      const n = words(area.value);
      count.textContent = n + "語" + (step.words ? "（目安 " + step.words.join("〜") + "語）" : "");
      models.hidden = ai.hidden = n < 4;
    };
    area.oninput = () => { state.texts[key] = area.value; save(); update(); complete(words(area.value) >= 4); };

    if (step.from) {
      const previous = ownText(step.from).trim();
      box.append(h("p", { class: "sub" }, "Must " + String(step.from).padStart(2, "0") + " で書いた文"), h("div", { class: "source mine", lang: previous ? "en" : null }, previous || "（まだ書いていません。ここから新しく書いても大丈夫です）"));
      if (previous) box.append(h("div", { class: "row" }, button("この文を下に入れる", () => { area.value = (previous + " " + area.value).trim(); area.oninput(); area.focus(); })));
    }
    if (step.outline) {
      const at = lesson.steps.findIndex(item => item.type === "outline");
      const memo = state.texts[textKey(lesson.no, at)] || {};
      box.append(h("p", { class: "sub" }, "構成メモ"), h("div", { class: "source" }, lesson.steps[at].fields.map(([id, name]) => h("div", {}, name + "：" + (memo[id]?.trim() || "―")))));
    }
    const request = hintOnly => () => freePrompt({ topic: lesson.title, task: step.prompt, mine: area.value, checks: step.checks, hintOnly });
    const ai = h("div", {}, h("h2", {}, "ChatGPTに見てもらう"),
      h("p", {}, "ヒントをもらって自分で直すほうが、力が付きます。"),
      askChatGPT("間違いとヒントだけ聞く", request(true)), askChatGPT("直し方まで聞く", request(false)));
    update();
    box.append(area, h("div", { class: "row" },
      button("表記をチェック", () => {
        if (!area.value.trim()) { out.replaceChildren(message("mid", "先に英文を書いてください。")); return; }
        const found = lint(area.value);
        out.replaceChildren(found.length ? message("mid", h("strong", {}, "見直す候補"), h("ul", {}, found.map(text => h("li", {}, rich(text))))) : message("good", "この教材で扱った表記の間違いは見つかりませんでした。文法や内容の全部を調べたわけではありません。"));
      }, true), count),
      previousText(step, key) || "", out, h("h2", {}, "自分で見直す"),
      ...step.checks.map((text, i) => {
        const id = key + "-" + i;
        const input = h("input", { type: "checkbox", onchange: () => { state.checks[id] = input.checked; save(); } });
        input.checked = Boolean(state.checks[id]);
        return h("label", { class: "check" }, input, h("span", {}, rich(text)));
      }),
      ai, models);

    if (BOOK === "writing" && lesson.no === 99 && state.texts["99-0"]?.trim()) box.append(h("details", {}, h("summary", {}, "最初に書いた文と見比べる"), h("p", { class: "mine en", lang: "en" }, state.texts["99-0"])));
  }
  return box;
}

const mustName = lesson => "Must " + String(lesson.no).padStart(2, "0") + " " + lesson.title;
// 復習の問題は項目の中にないので、同じ種類の問題がある場所へ戻す
function placeOf(tag) {
  for (const lesson of lessons) for (const [i, step] of lesson.steps.entries()) {
    const item = step.type === "drill" && step.items.find(x => x.tag === tag && x.model);
    if (item) return { href: "#/" + lesson.no + "/" + i, label: mustName(lesson) + "（" + step.name + "）", spot: item.model };
  }
  return { href: "#/review", label: "復習：" + tags[tag] };
}

function showLesson(no, index) {
  const lesson = lessons.find(item => item.no === no);
  if (!lesson) return showHome();
  index = Math.min(Math.max(index || 0, 0), lesson.steps.length - 1);
  const step = lesson.steps[index];
  here = { href: "#/" + no + "/" + index, label: mustName(lesson) + "（" + step.name + "）" };
  const doneKey = textKey(no, index);
  const last = index === lesson.steps.length - 1;
  const go = to => { location.hash = "#/" + no + "/" + to; };
  const next = button("", () => { if (last) location.hash = "#/"; else go(index + 1); }, true);
  const tabs = h("nav", { class: "steps", "aria-label": "学習の段階" });
  const refresh = () => {
    next.textContent = last ? "目次に戻る" : state.done[doneKey] ? "次へ：" + lesson.steps[index + 1].name : "飛ばして次へ";
    next.className = state.done[doneKey] ? "primary" : "";
    tabs.replaceChildren(...lesson.steps.map((item, i) => h("button", { type: "button", "aria-current": i === index ? "step" : null, onclick: () => go(i) }, (state.done[textKey(no, i)] ? "✓ " : "") + item.name)));
  };
  const rounds = h("div", { class: "readBox" });
  const body = renderStep(lesson, index, done => {
    const was = Boolean(state.done[doneKey]);
    state.done[doneKey] = done;
    if (done && !was && stepsDone(lesson) === lesson.steps.length && !countedNow(no)) addRound(no);
    save(); refresh();
    if (done !== was) drawRounds(rounds, lesson);
  });
  drawRounds(rounds, lesson);
  refresh();
  document.title = lesson.title + "｜" + about.name;
  view.replaceChildren(h("p", { class: "sub" }, "Must " + String(no).padStart(2, "0") + "　" + lesson.kind + "　", originalLink(BOOK, lesson.page, "原本を開く（PDF " + lesson.page + "–" + lesson.end + "）")),
    h("h1", {}, lesson.title), h("p", {}, lesson.goal), textbookLinks(no) || "", taizenLinks(no) || "", taizenTerms(lesson) || "", tabs,
    h("article", { class: "paper" }, h("h2", { style: "margin-top:0" }, step.name), body),
    h("div", { class: "foot" }, index ? button("戻る", () => go(index - 1)) : h("span"), next), rounds);
}

// ---------- 復習 ----------
function showReview(practice) {
  const queue = Object.keys(state.reviews).filter(tag => bank[tag] && (practice || state.reviews[tag].due <= day()));
  document.title = "復習｜" + about.name;
  const total = queue.length;
  let at = 0, right = 0;
  const draw = () => {
    if (at >= total) {
      view.replaceChildren(h("h1", {}, total ? "復習が終わりました" : "今日の復習はありません"), h("p", {}, total ? total + "問中" + right + "問、一度で正解しました。" + (practice ? "予定日は変えていません。" : "") : ""), h("a", { class: "btn", href: "#/" }, "目次に戻る"));
      return;
    }
    const tag = queue[at];
    here = placeOf(tag);
    const item = bank[tag][state.reviews[tag].next % bank[tag].length];
    const next = button(at + 1 < total ? "次の問題" : "結果を見る", () => { at++; draw(); view.focus(); }, true);
    next.hidden = true;
    const el = renderItem(item, {
      topic: tags[tag], tag,
      onMiss: () => practice ? undefined : recordMiss(tag),
      onEnd: first => { if (first) right++; if (!practice) recordReview(tag, first); next.hidden = false; }
    });
    view.replaceChildren(h("p", { class: "sub" }, (at + 1) + " / " + total + "　" + tags[tag]), h("h1", {}, practice ? "予定日の前に試す" : "今日の復習"), h("article", { class: "paper" }, el), h("div", { class: "foot" }, h("a", { href: "#/" }, "やめる"), next));
  };
  draw();
}

// ---------- 目次 ----------
function showHome() {
  document.title = about.name;
  const all = Object.entries(state.reviews).filter(([tag]) => bank[tag]).sort((a, b) => a[1].due.localeCompare(b[1].due));
  const due = all.filter(([, review]) => review.due <= day());
  const grown = lessons.filter(lesson => lesson.steps[ownIndex(lesson)].grow && ownText(lesson.no).trim());
  const row = lesson => {
    const done = stepsDone(lesson), times = timesOf(lesson.no);
    const first = lesson.steps.findIndex((_, i) => !state.done[textKey(lesson.no, i)]);
    return h("li", {}, h("div", {}, h("a", { class: "title", href: "#/" + lesson.no + "/" + Math.max(first, 0) }, "Must " + String(lesson.no).padStart(2, "0") + "　" + lesson.title), h("div", { class: "sub" }, lesson.kind + (times.length ? "　" + times.length + "回・前回 " + short(times.at(-1)) : ""))), h("span", { class: "sub" }, done === lesson.steps.length ? "✓ 完了" : done + " / " + lesson.steps.length + " 段階"));
  };
  view.replaceChildren(h("h1", {}, "先に書いて、間違いから学ぶ"),
    h("p", {}, about.lead),
    due.length ? h("div", { class: "due" }, h("p", {}, h("strong", {}, "今日の復習が" + due.length + "問あります　"), due.map(([tag]) => tags[tag]).join("、")), h("p", {}, h("a", { class: "btn primary", href: "#/review" }, "復習を始める"))) : "",
    ...chapters.map(([name, from, to]) => [name, lessons.filter(lesson => lesson.no >= from && lesson.no <= to)]).filter(([, group]) => group.length)
      .map(([name, group]) => {
        const finished = group.filter(lesson => lesson.steps.every((_, i) => state.done[textKey(lesson.no, i)])).length;
        const started = group.some(lesson => lesson.steps.some((_, i) => state.done[textKey(lesson.no, i)]));
        return h("details", { class: "chapter", open: (started && finished < group.length) || (!Object.keys(state.done).length && group[0] === lessons[0]) },
          h("summary", {}, h("strong", {}, name), h("span", { class: "sub" }, "　" + finished + " / " + group.length + " 項目")), h("ul", { class: "list" }, group.map(row)));
      }),
    h("h2", {}, "間違えたところ"),
    all.length ? h("ul", { class: "list" }, all.map(([tag, review]) => h("li", {}, h("div", {}, tags[tag]), h("span", { class: "sub" }, review.misses + "回間違えた　次の復習：" + (review.due <= day() ? "今日" : showDay(review.due)))))) : h("p", { class: "sub" }, "練習で間違えると、種類ごとにここへ入ります。翌日・1週間後・1か月後に、別の文で出題します。"),
    all.length > due.length ? h("p", { class: "row" }, h("a", { href: "#/practice" }, "予定日の前に試す")) : "",
    BOOK === "writing" ? h("h2", {}, "育てている文") : "",
    ...(BOOK !== "writing" ? [] : grown.length ? grown.map(lesson => h("div", {}, h("p", { class: "sub", style: "margin:12px 0 4px" }, "Must " + String(lesson.no).padStart(2, "0")), h("div", { class: "source mine en", lang: "en" }, ownText(lesson.no)))) : [h("p", { class: "sub" }, "Must 8・14・61・99 の最後に書いた文が、ここに並びます。")]),
    h("p", { class: "sub", style: "margin-top:36px" }, "記録はこの端末に保存され、「同期する」でほかの端末と共有できます。"));
}

function route() {
  hush();
  const [, a, b, mark] = location.hash.split("/");
  markTab(a === "review" || a === "practice" ? 1 : a === "history" ? 2 : 0);
  setSummary(a === "review" || a === "practice" ? "復習" : a === "history" ? "取り組んだ履歴" : Number(a) ? "Must " + a.padStart(2, "0") : `${lessons.length}項目のうち${lessons.filter(l => timesOf(l.no).length).length}項目に取り組んだ`);
  if (a !== "history") undoState = null;
  if (a === "review") showReview(false);
  else if (a === "practice") showReview(true);
  else if (a === "history") showHistory();
  else if (a) showLesson(Number(a), Number(b));
  else showHome();
  if (!showPhrase(mark)) scrollTo(0, 0);
}
// 別のタブで記録が変わったら読み直す（古い記録で上書きしないため）
function reread() {
  try { state = { ...EMPTY(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return; }
  undoState = null;
  const top = location.hash.split("/")[1];
  if (!top || top === "history") route();
}
setupShell({ tabs: [["目次", "#/"], ["復習", "#/review"], ["履歴", "#/history"]], ready: !!data, place: () => here });
if (data) {
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) reread(); });
  addEventListener("books-synced", reread); // 同期で、ほかの端末の記録が入ったとき
  addEventListener("hashchange", () => { route(); view.focus({ preventScroll: true }); });
  route();
}
