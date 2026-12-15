// 画面の組み立てと操作
"use strict";

import { BOOK, BOOK_KEY, BOOK_NAME, quiz, isQuiz, UNIT, LEVELS, LAST_NO, lvOf, lvName, lvShort, LV_WORD, AB } from "./book.js";
import { loadData, setData, STORE, dataKey } from "./data.js";
import { Player, defaultSettings, wordJa } from "./player.js";
import { authorize, uploadFromPc, downloadToDevice, deviceState, clearDevice, diagnose, CLIENT_KEY, hasToken, syncProgress, syncExplain, importFromFiles, classifyFiles, remoteInfo, setRemote, checkRemote } from "./drive.js";
import { keyOf, getRec, isKnown, setKnown, record, matchKnown, onProgressChange, mergeProgress, allProgress, applyMerged, addPlay, plays, resetPlays, errNote, setErr, errList, clearItems, snapshot, restoreRec } from "./progress.js";
import { judgeSentence, judgeWord, tokens } from "./judge.js";
import { explainSentence, webPrompt, hasOpenAI, OPENAI_KEY, OPENAI_MODEL, DEFAULT_MODEL } from "./openai.js";
import { getExplain, putExplain, allExplain, mergeExplain, applyExplain, onExplainChange } from "./explain.js";
import { Music, addTracks, listTracks, removeTrack, clearTracks } from "./music.js";

const $ = id => document.getElementById(id);
// 再生の操作のアイコン（iPhone・iPad では ⏮ ⏭ ⏸ の文字が灰色の絵文字になるので、自前の絵にして色をそろえる）
const ICON = {
  play: `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><rect x="5.5" y="4" width="4.5" height="16" rx="1.2" fill="currentColor"/><rect x="14" y="4" width="4.5" height="16" rx="1.2" fill="currentColor"/></svg>`,
  prev: `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><rect x="4" y="5" width="2.6" height="14" rx="1" fill="currentColor"/><path fill="currentColor" d="M20 5.8v12.4a.9.9 0 0 1-1.4.75L9.3 12.75a.9.9 0 0 1 0-1.5l9.3-6.2a.9.9 0 0 1 1.4.75z"/></svg>`,
  next: `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><rect x="17.4" y="5" width="2.6" height="14" rx="1" fill="currentColor"/><path fill="currentColor" d="M4 5.8v12.4a.9.9 0 0 0 1.4.75l9.3-6.2a.9.9 0 0 0 0-1.5L5.4 5.05A.9.9 0 0 0 4 5.8z"/></svg>`,
};
for (const [id, k] of [["prev", "prev"], ["t-prev", "prev"], ["next", "next"], ["t-next", "next"], ["bgm-prev", "prev"], ["bgm-next", "next"], ["play", "play"], ["t-replay", "play"], ["bgm-play", "play"]]) $(id).innerHTML = ICON[k];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---- 保存する状態 ----
export const APP_VERSION = "v87"; // sw.js の CACHE の番号と合わせる
const SKEY = BOOK + "-settings-v1", UKEY = BOOK + "-ui-v1"; // 設定と範囲は本ごと
if (isQuiz && !localStorage.getItem(SKEY)) { // でる1000問を初めて開いたとき：速さ・音楽などは究極の英単語の設定を引き継ぐ
  const s = JSON.parse(localStorage.getItem("uew-settings-v1") || "{}");
  localStorage.setItem(SKEY, JSON.stringify({ ...s, testDir: "choice", readMode: "en", bold: true, loop: false, loopLevel: false }));
}
const ALL_LV = () => Array.from({ length: LEVELS }, (_, i) => i + 1);
// アプリの選択（究極の英単語 / でる1000問）。選んだ本で画面を開き直す
$("book").value = BOOK;
const OPEN_DATA = "uew-open-data"; // 開き直したあとに、データの画面をもう一度出す印
function switchBook(v, openData = false) {
  if (busy) { $("book").value = $("d-book").value = BOOK; $("status").textContent = $("d-status").textContent = "取り込み・保存の途中なので、終わってから切り替えてください。"; return; }
  localStorage.setItem(BOOK_KEY, v);
  if (openData) sessionStorage.setItem(OPEN_DATA, "1");
  location.reload();
}
$("book").onchange = e => switchBook(e.target.value);
$("d-book").onchange = e => switchBook(e.target.value, true);
for (const el of document.querySelectorAll("[data-book-name]")) el.textContent = BOOK_NAME;
// データの画面の本の一覧：この端末に取り込んであるかも添える
function renderDataBook() {
  for (const o of $("d-book").options) {
    let st = null; try { st = JSON.parse(localStorage.getItem(o.value + "-book-state")); } catch {}
    o.textContent = (o.dataset.name ||= o.textContent) + (st ? "（取り込み済み）" : "（まだ）");
  }
  $("d-book").value = BOOK;
}
document.title = BOOK_NAME + (isQuiz ? "" : " リスニング");
$("r-lv-word").textContent = LV_WORD;
for (const id of ["r-from", "r-to"]) $(id).max = LAST_NO;
if (isQuiz) for (const [id, text, title] of [["lv-prev", "◀︎100", "前の100問へ"], ["lv-top", "⤒先頭", "この100問の先頭へ"], ["lv-next", "100▶︎", "次の100問へ"]]) { $(id).textContent = text; $(id).title = title; $(id).setAttribute("aria-label", title); }
// テストは「▶ スタート」を押してから音を出す（押すまでは、問題を移っても鳴らさない。「■ 停止」で元に戻る）
let started = false;
let lastJudge = null; // 直前の ○ ×（「↩ 取り消し」用）
const settings = { ...defaultSettings, jaDisplay: "tap", bold: true, testDir: "en-ja", testSpeak: true, testAutoCheck: false, shadowButton: true, shadowFactor: 1.5, myVoice: false, shadowHideEn: false, bgmVol: 30, bgmButton: true, bgmRepeat: "all", bgmIndex: 0, ...JSON.parse(localStorage.getItem(SKEY) || "{}"), loopOne: false }; // loopOne（1つだけ繰り返す）は開くたびにオフ
if (settings.readMode === "ja") settings.readMode = "both"; // 「日のみ」はなくした
const ui = {
  mode: "sentence",
  study: "learn", // learn: 学習 / test: テスト
  sentence: { levels: ALL_LV(), from: "", to: "", category: "", known: "", shuffle: false, seed: 1, index: 0, tindex: 0 },
  word: { levels: ALL_LV(), from: "", to: "", toeic: false, ps: false, known: "", shuffle: false, seed: 1, index: 0, tindex: 0 },
  ...JSON.parse(localStorage.getItem(UKEY) || "{}")
};
const saveSettings = () => localStorage.setItem(SKEY, JSON.stringify(settings));
// 前の版の「レベル1つだけ」（level）を、チェックのレベル（levels）に直す
for (const m of ["sentence", "word"]) { const f = ui[m]; if (!Array.isArray(f.levels)) f.levels = f.level ? [+f.level] : ALL_LV(); delete f.level; }
const saveUi = () => localStorage.setItem(UKEY, JSON.stringify(ui));

const player = new Player(settings);
let data = null;
let revealed = false;
let exOpen = false; // 例文の「文の構造の解説」（単語・フレーズ・解説）を開いているか。日本語を見るとは別
let step = null;

// ---- 並びを作る ----
function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function shuffle(arr, seed) {
  const r = rng(seed), a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// この端末に音声があるレベル（開発用サーバーで動かしているときは全部）
function availableLevels() {
  if (data?.dev || (isQuiz && data)) return null; // でる1000問は、音声が無くても問題は解ける
  const st = deviceState();
  if (!st?.packs) return new Set();
  return new Set(Object.values(st.packs).filter(p => p.kind === "en").map(p => p.level));
}
let levelsOnDevice = null;
function inRange(no, f) {
  if (levelsOnDevice && !levelsOnDevice.has(lvOf(no))) return false;
  if (!f.levels.includes(lvOf(no))) return false;
  if (f.from && no < +f.from) return false;
  if (f.to && no > +f.to) return false;
  return true;
}
function buildItems() {
  const f = ui[ui.mode];
  let items;
  if (ui.mode === "sentence") {
    items = data.sentences.filter(s => inRange(s.from, f) && (!f.category || s.category === f.category))
      .map(s => ({ kind: "sentence", s }));
  } else {
    items = data.words.filter(w => inRange(w.no, f) &&
      (!f.toeic || w.flags.some(x => /TOEIC/.test(x))) && (!f.ps || /^PS/.test(w.group || "")))
      .map(w => ({ kind: "word", w }));
  }
  inScope = items; // 「覚えた」で絞る前（覚えた数の表示用）
  if (f.known) items = items.filter(it => matchKnown(keyOf(it), f.known));
  if (isQuiz && f.knock && !f.shuffle) items.sort((a, b) => a.s.quiz.knockNo - b.s.quiz.knockNo);
  return f.shuffle ? shuffle(items, f.seed) : items;
}
let inScope = [];
const idxField = () => ui.study === "test" ? "tindex" : "index";
function reload(keepIndex = true) {
  levelsOnDevice = availableLevels();
  const items = buildItems();
  session = { c: 0, x: 0 };
  player.setItems(items, keepIndex ? ui[ui.mode][idxField()] || 0 : 0);
  renderSummary();
}

// ---- テスト ----
let session = { c: 0, x: 0 };            // このテストの正解・不正解の数
let tstate = { open: false, hint: false, listening: false, result: null, interim: "" };
const testing = () => ui.study === "test";
const askEn = () => settings.testDir !== "ja-en"; // 英語を見て意味を答える（シャドーイングも英語が問題）
const shadowing = () => settings.testDir === "shadow"; // 英語を聞いて、まねして言う
const dictating = () => settings.testDir === "dict"; // 英語を聞いて、キーボードで書き取る
const choosing = () => testing() && settings.testDir === "choice"; // 4択（でる1000問）

// ---- 表示 ----
function boldWords(s) {
  let html = esc(s.en);
  if (!settings.bold) return html;
  if (s.quiz) return `${esc(s.quiz.parts[0])}<b>${esc(s.quiz.choices[s.quiz.answer])}</b>${esc(s.en.slice(s.quiz.parts[0].length + s.quiz.choices[s.quiz.answer].length))}`; // 空所に入る正解を太字に
  const marks = [];
  for (const no of s.words) {
    const w = data.wordByNo.get(no); if (!w) continue;
    const base = w.word.toLowerCase();
    const stem = base.length > 4 ? base.replace(/(e|y)$/, "") : base;
    const re = new RegExp("\\b(" + stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[a-z]*)\\b", "i");
    html = html.replace(re, m => { marks.push([no, m, w.word]); return "\u0001" + (marks.length - 1) + "\u0002"; }); // いったん印に置き換え、あとで太字に（入れたタグの中の文字に、次の単語が当たらないように）
  }
  // 見出し語は太字にし、押すとその単語の音声
  return html.replace(/\u0001(\d+)\u0002/g, (_, k) => { const [no, m, word] = marks[+k]; return `<b data-play-word="${no}" title="押すと「${esc(word)}」を再生">${m}</b>`; });
}
const posTag = p => p ? `<span class="pos">${esc(p)}</span>` : "";
// カードの上の番号（例文：PS番号・レベル・カテゴリ／でる1000問：本冊と別冊の番号）
const metaOf = s => BOOK === "goi" ? `<span>問題 ${s.id}</span><span>ドリル ${Math.ceil(s.from / 8)}</span>` : s.quiz ? `<span>本冊 ${s.id}</span><span>別冊 ${String(s.quiz.knockNo).padStart(4, "0")}</span>` : `<span>${esc(s.id)}</span><span>Lv.${lvOf(s.from)}</span><span>${esc(s.category)}</span>`;
// 4択の選択肢。pick: 選んだ記号（"" = わからない）。答えたあとは正解と間違いに色を付ける
const choiceList = (q, open, pick) => `<div class="choices" role="group" aria-label="選択肢">${AB.map(a => `<button type="button" class="choice${open && a === q.answer ? " correct" : open && a === pick ? " incorrect" : ""}" data-choice="${a}" lang="en" ${open ? "disabled" : ""}><span class="ab">${a}</span><span>${esc(q.choices[a])}</span>${open && a === q.answer ? `<span class="mark">○ 正解</span>` : open && a === pick ? `<span class="mark">×</span>` : ""}</button>`).join("")}</div>`;
const jaClass = () => settings.jaDisplay !== "tap" ? "ja" : revealed ? "ja open" : "ja hidden"; // タップで表示：押すたびに開く ⇔ 閉じる

function renderSentence(s) {
  const showJa = settings.jaDisplay !== "hide" && !!s.ja;
  return `
    <div class="${step === "en" ? "playing-en" : ""}">
      <div class="meta">${metaOf(s)}</div>
      <p class="en">${boldWords(s)}</p>
      ${showJa ? `<p class="${jaClass()}" id="ja"><span>${esc(s.ja)}</span></p>` : ""}
    </div>
    ${sentenceDetail(s)}`;
}

// 例文の「文の構造の解説」部分（単語・フレーズ・解説）。学習とテストで共通
function sentenceDetail(s) {
  const words = s.words.map(no => data.wordByNo.get(no)).filter(Boolean);
  const showJa = settings.jaDisplay !== "hide", always = settings.jaDisplay === "always" && !testing();
  const phrases = (s.phrases || []).map(p => `<div><span class="p-en">${esc(p.en)}</span> <span class="p-ja">${esc(p.ja)}</span></div>`).join("");
  return `
    ${exOpen && !always ? `<div class="ex-head"><span>📖 ${EX_NAME}</span><button type="button" class="btn" data-ex-hide>閉じる</button></div>` : ""}
    ${s.quiz ? (exOpen || (showJa && always) ? `
    <div class="sub">
      ${choosing() ? "" : choiceList(s.quiz, true, null)}
      ${s.ja && testing() ? `<h3>和訳</h3><p class="p-ja book-note">${esc(s.ja)}</p>` : ""}
      ${s.quiz.point ? `<h3>ポイント</h3><p class="book-note"><b>${esc(s.quiz.point.split("\n")[0])}</b>${esc(s.quiz.point.slice(s.quiz.point.split("\n")[0].length))}</p>` : ""}
      <h3>本の解説</h3><p class="book-note">${s.quiz.explanation ? esc(s.quiz.explanation) : `<span class="hint">この問題の解説はデータに入っていません（下の「ChatGPT に聞く」で作れます）。</span>`}</p>
      ${s.quiz.notes ? `<h3>TEX's notes</h3><p class="book-note">${esc(s.quiz.notes)}</p>` : ""}
      ${s.quiz.vocab ? `<h3>注（語句）</h3><p class="book-note">${esc(s.quiz.vocab)}</p>` : ""}
    </div>` : "") : exOpen || (showJa && always) ? `
    <div class="sub">
      <h3>この例文の単語</h3>
      <ul class="words-in">${words.map(w => `
        <li><span class="w">${esc(w.word)}</span><span>${esc(wordJa(w, "first"))}</span>
        <button data-play-word="${w.no}" aria-label="${esc(w.word)} を再生">🔊</button></li>`).join("")}
      </ul>
      ${phrases ? `<h3>使える★フレーズ</h3>${phrases}` : ""}
    </div>` : ""}
    ${explainBlock(s)}`;
}
function renderWord(w) {
  const showJa = settings.jaDisplay !== "hide";
  const open = showJa && (revealed || settings.jaDisplay === "always");
  const flags = [...w.flags, w.countable].filter(Boolean).map(f => `<span class="flag">${esc(f)}</span>`).join("");
  const phrases = w.phrases.map(p => `<div><span class="p-en">${esc(p.en)}</span> <span class="p-ja">${esc(p.ja)}</span></div>`).join("");
  const ex = [w.example, ...(w.examples || [])].filter(e => e?.en).map(e => `<div><span class="p-en">${esc(e.en)}</span> <span class="p-ja">${esc(e.ja)}</span></div>`).join("");
  const sent = /^PS/.test(w.group || "") ? data.sentenceById.get(w.group) : null;
  return `
    <div class="${step === "en" ? "playing-en" : ""}">
      <div class="meta"><span>${String(w.no).padStart(5, "0")}</span><span>Lv.${w.level}</span><span>${esc(w.group || "")}</span>${w.category ? `<span>${esc(w.category)}</span>` : ""}</div>
      <p class="word">${esc(w.word)}</p>
      <div class="ipa">${w.ipa ? "[" + esc(w.ipa) + "]" : ""}${w.variant ? " (" + esc(w.variant) + ")" : ""}</div>
    </div>
    ${showJa ? `<div class="${jaClass()}" id="ja"><ul class="senses">${w.senses.map(s => `<li>${posTag(s.pos)}${esc(s.text)}</li>`).join("")}</ul></div>` : ""}
    ${open ? `
      ${flags ? `<div class="flags">${flags}</div>` : ""}
      <div class="sub">
        ${w.forms ? `<div>活用: ${esc(w.forms)}</div>` : ""}
        ${w.patterns ? `<div>文型: ${esc(w.patterns)}</div>` : ""}
        ${phrases ? `<h3>頻出表現</h3>${phrases}` : ""}
        ${ex ? `<h3>フレーズ例</h3>${ex}` : ""}
        ${w.toeic?.en ? `<h3>TOEIC</h3><div><span class="p-en">${esc(w.toeic.en)}</span><br><span class="p-ja">${esc(w.toeic.ja)}</span></div>` : ""}
        ${sent ? `<h3>例文 ${esc(sent.id)}</h3><div><span class="p-en">${boldWords(sent)}</span><br><span class="p-ja">${esc(sent.ja)}</span></div>` : ""}
      </div>` : ""}`;
}

const MODE_NAME = { choice: "4択", "en-ja": "英→意味", "ja-en": "日→英", shadow: "シャドーイング", dict: "書き取り" };
// 日時の短い表示（今年なら年を省く）
const when = ms => { const d = new Date(ms), now = new Date(); return (d.getFullYear() === now.getFullYear() ? "" : d.getFullYear() + "/") + `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const lastTest = r => r?.t ? `${when(r.t)}${r.tm ? " " + (MODE_NAME[r.tm] || r.tm) : ""} ${r.r ? "○" : "×"}` : "";
// 「覚えた」ボタンと、これまでのテスト結果
function checkButton(item) {
  const k = keyOf(item), r = getRec(k);
  const rec = r && (r.c || r.x) ? `<span class="rec" title="最後にテスト: ${lastTest(r)}">テスト ○${r.c || 0} ×${r.x || 0}</span>` : "";
  const n = plays(k);
  return `<span class="rec" title="${r?.pt && n ? "最後に聞いた: " + when(r.pt) : ""}">聞いた ${n}回</span>${rec}<button class="errbtn" data-err aria-pressed="${errNote(k) != null}" title="OCR の読み間違いを記録">⚠ 誤り</button>`; // 「覚えた」は下のボタンの並びにある（学習・テスト共通）
}

// テストの問題カード
function hintOf(en) {
  return en.split(/\s+/).map(w => w.replace(/[A-Za-z]/g, (c, i) => i === 0 || !/[A-Za-z]/.test(w[i - 1] || "") ? c : "_")).join(" ");
}
// 4択の問題カード：選んだらその場で判定・記録し、和訳と解説を出す
function renderChoice({ s }) {
  const q = s.quiz, open = tstate.open, ok = tstate.pick === q.answer;
  return `
    <div class="meta">${metaOf(s)}</div>
    <p class="en">${open ? boldWords(s) : q.parts.map(esc).join(`<span class="blank">　　　</span>`)}</p>
    ${choiceList(q, open, tstate.pick)}
    ${open ? `<p class="choice-verdict ${ok ? "ok" : "ng"}" role="status">${ok ? "○ 正解" : `× 不正解　正解は (${q.answer}) ${esc(q.choices[q.answer])}`}</p>${sentenceDetail(s)}`
    : `<div class="reveal-row"><button type="button" class="btn" data-choice="">わからない（× にして答えを見る）</button></div>`}`;
}
function pickChoice(a) {
  const it = player.current; if (!it?.s?.quiz || tstate.open) return;
  const q = it.s.quiz, ok = a === q.answer, k = keyOf(it);
  cancelAuto();
  lastJudge = { k, prev: snapshot(k), index: player.index, ok };
  Object.assign(tstate, { open: true, pick: a }); exOpen = true;
  record(k, ok, "choice", [], { score: ok ? 1 : 0, heard: a ? `(${a}) ${q.choices[a]}` : "わからない" });
  if (settings.testAutoCheck) setKnown(k, ok);
  session[ok ? "c" : "x"]++;
  renderSummary(); renderCard();
  $("status").textContent = player.index < player.items.length - 1 ? "" : `最後の問題でした（今回 ○${session.c} ×${session.x}）`;
  if (settings.testSpeak) playTest(it, "en"); // 答えたあとに、正解の入った英文を流す
}
function renderTest(item) {
  if (choosing()) return renderChoice(item);
  const isS = item.kind === "sentence";
  const en = isS ? item.s.en : item.w.word;
  const meta = isS ? metaOf(item.s)
    : `<span>${String(item.w.no).padStart(5, "0")}</span><span>Lv.${item.w.level}</span>`;
  const enHtml = isS ? `<p class="en">${esc(en)}</p>` : `<p class="word">${esc(en)}</p><div class="ipa">${item.w.ipa ? "[" + esc(item.w.ipa) + "]" : ""}</div>`;
  const jaHtml = isS ? `<p class="ja prompt">${esc(item.s.ja)}</p>`
    : `<ul class="senses ja prompt">${item.w.senses.map(s => `<li>${posTag(s.pos)}${esc(s.text)}</li>`).join("")}</ul>`;
  const prompt0 = dictating() ? `<p class="hint">英語を聞いて、聞こえたとおりに入力してください（Enter で答え合わせ）。</p>
      <textarea id="dict-input" class="dict" rows="${isS ? 3 : 1}" lang="en" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"
        placeholder="${isS ? "聞こえた英文" : "聞こえた単語"}" ${tstate.open ? "readonly" : ""}>${esc(tstate.typed || "")}</textarea>`
    : askEn() ? enHtml : jaHtml;
  // シャドーイングで英文を隠す：判定か答えを見るまでは、耳だけでまねする
  const hideEn = shadowing() && settings.shadowHideEn && !tstate.open && !tstate.result;
  let answer = dictating() ? enHtml + jaHtml : askEn() ? jaHtml : enHtml;
  let prompt = hideEn ? `<p class="en hidden-en" aria-label="英文は隠しています">${en.split(/\s+/).map(() => "？").join(" ")}</p>` : prompt0; // 1語ごとに ？
  // 音声・入力で答えたときは、言えなかった（書けなかった）単語に印を付ける
  //   シャドーイング：問題の英文に / 英作文・ディクテーション：答えの英文に
  const r = tstate.result;
  if (r && isS && r.exp) {
    // 表示は元の文のまま。1語ずつ比べた単語に直して、言えなかった語に印を付ける
    let i = 0;
    const marked = en.split(/\s+/).map(w => { const n = tokens(w).length; const ok = r.hit.slice(i, i + n).every(Boolean); i += n; return ok ? esc(w) : `<span class="miss">${esc(w)}</span>`; });
    const html = `<p class="en">${i === r.exp.length ? marked.join(" ") : esc(en)}</p>`;
    if (shadowing()) prompt = html; else if (dictating()) answer = html + jaHtml; else if (!askEn()) answer = html;
  }
  const how = dictating() ? "あなたの入力" : "聞き取り";
  // 聞き取った（入力した）文にも、問題と合わなかった語に印を付ける
  let heardHtml = esc(r?.heard || "（聞き取れませんでした）");
  if (r?.gotHit && r.heard) { let j = 0; heardHtml = r.heard.split(/\s+/).map(w => { const n = tokens(w).length; const ok = r.gotHit.slice(j, j + n).every(Boolean); j += n; return ok ? esc(w) : `<span class="extra">${esc(w)}</span>`; }).join(" "); }
  const last = (getRec(keyOf(item))?.h || []).filter(h => h[1] === settings.testDir).at(-1);
  const lastHtml = last && !r && !tstate.listening ? `<p class="hint">前回：${last[3]}%（${when(last[0])}）${shadowing() ? "「" + esc(last[4]) + "」" : ""}</p>` : "";
  const heard = tstate.listening ? `<div class="heard"><span class="listening">● ${tstate.autoUntil ? `録音中（約 ${Math.round((tstate.autoUntil - Date.now()) / 1000)} 秒）` : "聞いています…"}</span> ${esc(tstate.interim)}</div>`
    : r ? `<div class="heard"><span class="verdict ${r.ok ? "ok" : "ng"}">${r.ok ? "○ 正解のようです" : "× 違うようです"}</span>${isS ? `（一致 ${Math.round(r.score * 100)}%）` : ""}<br>${how}: ${heardHtml}${lastVoice && lastVoice.it === item ? `<br><button type="button" class="ex-btn sub" data-my-voice>🔈 自分の声を聞く</button>` : ""}<br><small>${tstate.auto ? `自動で ${r.ok ? "○" : "×"} を記録して次へ進みます。判定が違うときは、すぐもう一方を押してください。` : `合っていれば下の ${r.ok ? "○" : "×"} を、判定が違えばもう一方を押してください。`}</small></div>` : "";
  return `
    <div class="meta">${meta}</div>
    ${prompt}
    ${!askEn() && tstate.hint && !tstate.open ? `<p class="hintline">${esc(hintOf(en))}</p>` : ""}
    ${heard}${lastHtml}
    ${tstate.open ? `<div class="answer">${answer}</div>` : `<div class="reveal-row"><button type="button" class="btn primary" data-reveal>${dictating() ? "答え合わせ" : "答えを見る"}</button></div>`}
    ${isS && tstate.open ? sentenceDetail(item.s) : ""}`;
}
function renderTestControls() {
  if (!testing()) return;
  const r = tstate.result;
  $("t-right").classList.toggle("suggest", !!r?.ok);
  $("t-wrong").classList.toggle("suggest", !!r && !r.ok);
  $("judge-row").hidden = choosing(); // 4択は自動で判定するので ○ × は出さない
  $("t-mic").hidden = (askEn() && !shadowing()) || !getSR() || (autoShadow() && !tstate.listening);
  $("t-hint").hidden = askEn();
  $("t-mic").setAttribute("aria-pressed", String(tstate.listening));
  $("t-mic").textContent = tstate.listening ? "■ 話し終えた" : shadowing() ? "🎤 まねして言う" : "🎤 話して答える";
  { const run = started && !paused; $("t-replay").innerHTML = run ? ICON.pause : ICON.play; $("t-replay").setAttribute("aria-label", !started ? "スタート" : run ? "一時停止" : "再開"); $("t-replay").title = $("t-replay").getAttribute("aria-label"); }
  $("t-right").disabled = $("t-wrong").disabled = !tstate.open; // 答え（または判定）を見る前は押せない（押し間違いで記録しないように）
  $("t-undo").hidden = !lastJudge;
  $("t-replay").disabled = choosing() && !tstate.open; // 4択の英文は正解を含むので、答えるまでは流せない
  if (choosing()) { const on = !player.once.paused && !player.once.ended; $("t-replay").innerHTML = on ? ICON.pause : ICON.play; $("t-replay").title = on ? "一時停止" : tstate.open ? "英文を聞く" : "答えると英文を聞けます"; $("t-replay").setAttribute("aria-label", $("t-replay").title); }
}
for (const ev of ["play", "pause", "ended"]) player.once.addEventListener(ev, () => { if (choosing()) renderTestControls(); });

function renderKnownBtn() {
  const it = player.current, on = !!it && isKnown(keyOf(it));
  $("t-known").disabled = !it; $("t-known").setAttribute("aria-pressed", String(on)); $("t-known").classList.toggle("on", on); $("t-known").textContent = on ? "✓ 覚えた（済）" : "✓ 覚えた";
}
function renderCard() {
  const item = player.current;
  const card = $("card");
  if (!data || (levelsOnDevice && !levelsOnDevice.size)) {
    card.innerHTML = `<div class="empty"><p>この端末にはまだ「${BOOK_NAME}」のデータがありません。</p>
      <button class="primary" data-open-data>データを取り込む</button></div>`;
    renderPosition(); return;
  }
  if (!item) { card.innerHTML = `<p class="empty">この範囲には項目がありません。「範囲」を変えてください。</p>`; renderPosition(); return; }
  const focused = ["err-note", "ex-draft", "dict-input"].includes(document.activeElement?.id) ? document.activeElement.id : null; // 書いている途中の欄は、描き直しても書き続けられるように
  card.innerHTML = testing() ? renderTest(item) : item.kind === "sentence" ? renderSentence(item.s) : renderWord(item.w);
  card.querySelector(".meta")?.insertAdjacentHTML("afterbegin", `<span id="pos-label" class="pos-frac" title="範囲の中で何番目か"></span>`); // 左端：範囲の中の位置（分母の位置は固定）
  card.querySelector(".meta")?.insertAdjacentHTML("beforeend", checkButton(item));
  card.querySelector(".meta")?.insertAdjacentHTML("afterend", errBlock(item));
  if (focused && $(focused)) { const el = $(focused); el.focus(); el.setSelectionRange?.(el.value.length, el.value.length); }
  renderPosition();
  renderTestControls(); renderKnownBtn();
  updateMediaSession(item);
}

// ---- 位置バー：全体（例文 2199／単語 12000）の上で、今の「範囲」を濃く、ほかを淡く。レベルの区切りに縦棒 ----
//   バーの目盛りは全体の番号。範囲の外をさわったら、いちばん近い範囲内の項目へ
let posFor = null, posAll = [], posSorted = [], lvStarts = [];
const fullList = () => ui.mode === "sentence" ? data.sentences : data.words;
function preparePos() {
  const items = player.items;
  if (posFor === items && posFor.length === posSorted.length) return; posFor = items;
  const all = fullList(), at = new Map(all.map((x, i) => [x, i]));
  posAll = items.map(it => at.get(it.kind === "sentence" ? it.s : it.w) ?? 0); // 範囲の i 番目 → 全体の番号
  posSorted = posAll.map((g, i) => [g, i]).sort((p, q) => p[0] - q[0]);
  const N = all.length, x = g => `calc(9px + (100% - 18px) * ${N > 1 ? g / (N - 1) : 0})`;
  const lv = it => it.from ? lvOf(it.from) : it.level; // 例文は番号から、単語はそのまま
  const ticks = [];
  const starts = []; // [そのレベルの最初の番号, レベル]
  for (let i = 0; i < N; i++) if (!i || lv(all[i]) !== lv(all[i - 1])) starts.push([i, lv(all[i])]);
  for (const [i] of starts) ticks.push(`<i class="tick" style="left:${i ? x(i - 0.5) : "9px"}"></i>`); // 各レベルの始まりに縦棒（その下に番号）。Lv1 は左端
  lvStarts = starts.map(([i]) => i);
  // 各レベルの縦棒の下に番号（Lv1 は左端）。押すとそのレベルの最初へ
  $("lv-labels").innerHTML = starts.map(([i, l], k) => { const e = k + 1 < starts.length ? starts[k + 1][0] : N; const inR = posSorted.some(([p]) => p >= i && p < e); return `<button type="button" data-lv-start="${i}" class="${inR ? "" : "out"}" style="left:${i ? x(i - 0.5) : "9px"}" data-lv="${l}" title="${lvName(l)} の最初へ">${lvShort(l)}</button>`; }).join("");
  requestAnimationFrame(spreadLvLabels);
  // 範囲に入っている所を、続いている塊ごとに濃く塗る
  const segs = []; let s = null, prev = -2;
  for (const [g] of posSorted) { if (g !== prev + 1) { if (s !== null) segs.push([s, prev]); s = g; } prev = g; }
  if (s !== null) segs.push([s, prev]);
  const seg = ([p, q]) => `<b style="left:${x(p - 0.5)};width:calc((100% - 18px) * ${N > 1 ? (q - p + 1) / (N - 1) : 1})"></b>`;
  $("lv-ticks").innerHTML = `<span class="bar"></span>${segs.map(seg).join("")}${ticks.join("")}`;
  $("pos-slider").max = Math.max(0, N - 1);
}
// 全体の番号 g に、いちばん近い範囲内の項目（範囲での位置）
function nearestInRange(g) {
  if (!posSorted.length) return 0;
  let lo = 0, hi = posSorted.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (posSorted[m][0] < g) lo = m + 1; else hi = m; }
  const c = posSorted[lo], p = posSorted[lo - 1];
  return p && g - p[0] <= c[0] - g ? p[1] : c[1];
}
function renderPosition() {
  if (!data) return; // まだ取り込んでいない端末
  const n = player.items.length;
  preparePos();
  $("pos-slider").value = posAll[player.index] ?? 0;
  const lb = $("pos-label"); if (lb) lb.innerHTML = n ? `${player.index + 1}<span class="den">/${n}</span>` : "0/0";
}

function renderSummary() {
  const f = ui[ui.mode];
  const parts = [];
  parts.push(fmtLevels(f.levels));
  if (f.from || f.to) parts.push(`${f.from || 1}〜${f.to || LAST_NO}`);
  if (ui.mode === "sentence" && f.category) parts.push(f.category);
  if (ui.mode === "word" && f.toeic) parts.push("TOEIC頻出");
  if (ui.mode === "word" && f.ps) parts.push("例文の単語");
  if (f.known) parts.push({ unknown: "未チェック", known: "覚えた", wrong: "前回×", untested: "未テスト", err: "誤り記録", weak: "苦手" }[f.known]);
  if (f.shuffle) parts.push("シャッフル"); else if (f.knock) parts.push("別冊の順");
  const known = inScope.filter(it => isKnown(keyOf(it))).length;
  const tally = testing() && session.c + session.x ? ` ・ 今回 ○${session.c} ×${session.x}` : "";
  $("range-summary").textContent = parts.join(" ・ ") + ` （${player.items.length}件・覚えた ${known}/${inScope.length}）` + tally;
  $("r-count").textContent = ui[ui.mode].levels.length ? `${player.items.length}件` : "0件（レベルを1つ以上チェックしてください）";
}

function renderControls() {
  $("play").innerHTML = player.playing ? ICON.pause : ICON.play;
  $("play").setAttribute("aria-label", player.playing ? "一時停止" : "再生");
  for (const b of $("read-mode").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === settings.readMode));
  $("en-rate").value = settings.enRate;
  $("en-rate-out").textContent = settings.enRate.toFixed(1) + "×";
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", String(b.dataset.mode === ui.mode));
  document.body.dataset.mode = ui.mode;
  document.body.dataset.study = ui.study;
  for (const b of $("study").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === ui.study));
  for (const b of $("test-dir").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === settings.testDir));
}

// ---- ロック画面・イヤホンの操作 ----
function updateMediaSession(item) {
  if (!("mediaSession" in navigator)) return;
  const title = item.kind === "sentence" ? item.s.en : item.w.word;
  const artist = item.kind === "sentence" ? item.s.id : "Lv." + item.w.level + " " + String(item.w.no).padStart(5, "0");
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: BOOK_NAME });
}
if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler("play", () => player.play());
  navigator.mediaSession.setActionHandler("pause", () => player.pause());
  navigator.mediaSession.setActionHandler("nexttrack", () => player.go(1));
  navigator.mediaSession.setActionHandler("previoustrack", () => learnPrev());
}

// ---- イベント ----
player.addEventListener("card", () => {
  revealed = false; exOpen = false;
  stopListening(true); cancelAuto(); clearLastVoice();
  tstate = { open: false, hint: false, listening: false, result: null, interim: "", typed: "" };
  ui[ui.mode][idxField()] = player.index; saveUi();
  renderCard();
  if (testing() && !choosing() && started && (settings.testSpeak || autoShadow()) && !holdOr(speakPrompt)) speakPrompt();
  if (testing() && dictating()) $("dict-input")?.focus();
});

// ---- テストの操作 ----
let userActed = false; // 画面を触る前は音を出さない（ブラウザが許さないため） 
// ボタンを使わないシャドーイング：英語が流れ終わったら自動で録音し、「音声の長さ × 倍」で止めて自動で判定する
const autoShadow = () => testing() && shadowing() && !settings.shadowButton && !!getSR();
let autoToken = 0, autoTimer = null;
// 一時停止：音声はその場で止める。自動のシャドーイングは区切り（音声が流れ終わった後・判定の後）で止まり、「再開」で続きから
let paused = false, resumeFn = null;
const holdOr = fn => { if (paused) { resumeFn = fn; renderTestControls(); return true; } return false; };
const cancelAuto = () => { autoToken++; clearTimeout(autoTimer); autoTimer = null; stopVoiceAudio(); };
let onceItem = null; // テストで最後に音声を流した項目（4択の ▶ で、前の問題の続きを流さないように）
const playTest = (it, lang) => {
  onceItem = it;
  const p = player.playOnce(it, lang);
  // 聞いた回数は、英語が最後まで流れたときだけ数える（押し間違えてすぐ止めたものは数えない）
  if (lang === "en") p.then(() => { const a = player.once, src = a.src; a.addEventListener("ended", () => { if (a.src === src) addPlay(keyOf(it)); }, { once: true }); });
  if (lang === "en" && autoShadow() && !tstate.open && !tstate.result && !rec) {
    const tok = ++autoToken;
    p.then(() => player.once.addEventListener("ended", () => {
      if (tok !== autoToken || player.current !== it || tstate.open || rec) return;
      const a = player.once, sec = (a.duration / (a.playbackRate || 1)) * settings.shadowFactor;
      const go = () => listen(false, Math.max(2, Number.isFinite(sec) ? sec : 4) + 0.5); // 認識の立ち上がり分を少し足す
      if (!holdOr(go)) go();
    }, { once: true }));
  }
};
let promptAt = 0; // 問題を流し始めた時刻（⏮ の判断に使う）
const speakPrompt = () => { const it = player.current; if (it) { promptAt = Date.now(); playTest(it, askEn() ? "en" : "ja"); } };
function reveal() {
  if (tstate.open || choosing()) return;
  const it = player.current;
  // ディクテーション：入力した英語を正解と比べる
  if (dictating() && it) {
    const typed = (tstate.typed || "").trim();
    if (typed) tstate.result = it.kind === "sentence" ? judgeSentence(it.s.en, [typed]) : judgeWord(it.w.word, [typed]);
  }
  tstate.open = true; renderCard();
  if (it && started && settings.testSpeak) playTest(it, askEn() && !dictating() ? "ja" : "en"); // 音は「▶ スタート」のあとだけ
}
function judge(ok) {
  const it = player.current; if (!it) return;
  const k = keyOf(it);
  // 言えなかった・書けなかった単語（例文は印の付いた語、単語はその語そのもの）
  const r = tstate.result;
  const missed = r?.exp ? r.exp.filter((w, i) => !r.hit[i]) : !ok && it.kind === "word" && settings.testDir !== "en-ja" ? [tokens(it.w.word).join(" ")] : [];
  lastJudge = { k, prev: snapshot(k), index: player.index, ok }; // 押し間違えたときに「↩ 取り消し」で戻せるように
  record(k, ok, settings.testDir, missed, r && r.heard ? { score: r.score, heard: r.heard } : null);
  if (settings.testAutoCheck) setKnown(k, ok);
  session[ok ? "c" : "x"]++;
  renderSummary();
  if (player.index < player.items.length - 1) player.go(1);
  else { renderCard(); $("status").textContent = `最後の問題でした（今回 ○${session.c} ×${session.x}）`; }
}

// ---- 音声入力（ブラウザの音声認識。iPhone は Safari の音声認識を使う） ----
const getSR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function stopListening(cancel = false) {
  if (!rec) return;
  const r = rec; rec = null;
  if (cancel) { r.onresult = r.onend = r.onerror = null; try { r.abort(); } catch {} tstate.listening = false; stopMic(); discardVoice(); }
  else try { r.stop(); } catch {}
}
// iPhone の注意：音声を流している最中・直後に音声認識を始めると「aborted」で止まることがある。
//   → 始める前に音を止める。始めてすぐ aborted になったら、少し待って新しく作り直し、1回だけやり直す。
function listen(retry = false, autoSec = 0) {
  if (rec && !retry) { stopListening(); return; }
  if (!autoSec) cancelAuto();
  const it = player.current; if (!it) return;
  player.pause(); window.speechSynthesis?.cancel();
  const SR = getSR(); const r = new SR();
  r.lang = "en-US"; r.interimResults = true; r.maxAlternatives = 5; r.continuous = !!autoSec; // 自動のときは、途中で黙っても決めた時間まで聞く
  let alts = [], startedAt = 0, again = false;
  const tok = autoToken;
  r.onstart = () => {
    startedAt = Date.now();
    if (autoSec) { tstate.autoUntil = Date.now() + autoSec * 1000; renderCard(); const tick = setInterval(() => { if (rec !== r) clearInterval(tick); else renderCard(); }, 1000); setTimeout(() => { if (rec === r) try { r.stop(); } catch {} }, autoSec * 1000); }
  };
  r.onresult = e => {
    const res = [...e.results];
    if (res.length === 1) alts = [...res[0]].map(a => a.transcript);
    else alts = [res.map(x => x[0].transcript).join(" ")];
    tstate.interim = alts[0] || ""; renderCard();
  };
  r.onerror = e => {
    if (e.error === "aborted" && !retry && !alts.length && (!startedAt || Date.now() - startedAt < 2000)) { again = r._again = true; return; }
    const msg = { "not-allowed": "マイクか音声認識が許可されていません（iPhone: 設定 → アプリ → Safari → マイク、設定 → プライバシーとセキュリティ → 音声認識）。",
      "service-not-allowed": "この端末・ブラウザでは音声認識を使えません（ホーム画面のアプリで使えないときは Safari で開いて試してください）。",
      "no-speech": "声が聞き取れませんでした。もう一度押して話してください。", "audio-capture": "マイクが見つかりません。",
      "network": "音声認識の通信ができませんでした。",
      "aborted": "音声認識が途中で止まりました。音が鳴り終わってから、もう一度押してください。" }[e.error] || "音声認識のエラー：" + e.error;
    $("status").textContent = msg;
  };
  r.onend = () => {
    if (rec === r) rec = null;
    if (again) { // すぐ止まったので、少し待って作り直す
      rec = r; // 待っている間に押されても二重に始めない
      setTimeout(() => { if (rec === r) { rec = null; listen(true, autoSec); } }, 700);
      return;
    }
    tstate.listening = false; tstate.autoUntil = 0;
    if (autoSec) { // 自動：聞き取れなくても × として判定し、少し結果を見せてから記録して次へ
      if (tok !== autoToken || player.current !== it) return;
      tstate.result = it.kind === "sentence" ? judgeSentence(it.s.en, alts.length ? alts : [""]) : judgeWord(it.w.word, alts.length ? alts : [""]);
      tstate.open = true; tstate.auto = true; renderCard();
      const next = () => { if (tok === autoToken && player.current === it && tstate.result) judge(tstate.result.ok); };
      voiceDone.then(() => { if (tok !== autoToken || player.current !== it) return; if (!holdOr(next)) autoTimer = setTimeout(() => { autoTimer = null; if (!holdOr(next)) next(); }, 3000); });
      return;
    }
    if (alts.length) {
      tstate.result = it.kind === "sentence" ? judgeSentence(it.s.en, alts) : judgeWord(it.w.word, alts);
      tstate.open = true;
      // 認識が終わりきってから、お手本を流す（すぐ鳴らすと次の認識に響くことがある）
      if (started && settings.testSpeak) voiceDone.then(() => setTimeout(() => { if (player.current === it && !rec) playTest(it, "en"); }, 400));
    }
    renderCard();
  };
  rec = r;
  tstate.listening = true; tstate.interim = ""; tstate.result = null; $("status").textContent = "";
  renderCard();
  startWithMic(r); // 押した操作の中で始める（iPhone は、操作の外で始めると止められることがある）
}

// ---- シャドーイング：自分の声を録音し、終わったら再生する（録音はどこにも残さない） ----
// lastVoice: いまの問題で録った声（この問題にいる間だけ、ボタンで何度でも聞ける。問題を移ったら消す）
let voice = null, voiceAudio = null, voiceDone = Promise.resolve(), lastVoice = null;
function clearLastVoice() { if (lastVoice) URL.revokeObjectURL(lastVoice.url); lastVoice = null; }
function playLastVoice() {
  if (!lastVoice) return Promise.resolve();
  if (voiceAudio) voiceAudio.pause();
  return new Promise(resolve => {
    const a = voiceAudio = new Audio(lastVoice.url);
    const done = () => { if (voiceAudio === a) voiceAudio = null; $("status").textContent = ""; resolve(); };
    a.onended = a.onerror = a.onpause = done;
    $("status").textContent = "🔈 あなたの声を再生しています…";
    a.play().catch(done);
  });
}
async function startVoice() {
  voiceDone = Promise.resolve();
  if (!settings.myVoice || !shadowing() || !window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return;
  try {
    const id = localStorage.getItem(MIC_KEY);
    const stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true }).catch(() => navigator.mediaDevices.getUserMedia({ audio: true }));
    const mr = new MediaRecorder(stream), chunks = [];
    mr.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    mr.start();
    voice = { mr, chunks, stream };
  } catch { voice = null; $("status").textContent = "自分の声を録音できませんでした（マイクの許可を確かめてください）。"; }
}
function discardVoice() {
  const v = voice; voice = null; if (!v) return;
  v.mr.ondataavailable = null; try { v.mr.stop(); } catch {} v.stream.getTracks().forEach(t => t.stop());
}
// 録音を止めて再生する。再生が終わったら解決する
function finishVoice() {
  const v = voice; voice = null;
  if (!v) return Promise.resolve();
  return new Promise(resolve => {
    v.mr.onstop = () => {
      v.stream.getTracks().forEach(t => t.stop());
      if (!v.chunks.length) return resolve();
      clearLastVoice();
      lastVoice = { url: URL.createObjectURL(new Blob(v.chunks, { type: v.mr.mimeType || "audio/mp4" })), it: player.current };
      renderCard();
      playLastVoice().then(resolve);
    };
    try { v.mr.stop(); } catch { resolve(); }
  });
}
function stopVoiceAudio() { discardVoice(); if (voiceAudio) { voiceAudio.pause(); voiceAudio = null; } }
$("card").addEventListener("click", e => { if (e.target.closest("[data-my-voice]")) { cancelAuto(); playLastVoice(); } });

// 設定で選んだマイクで聞く（Chrome / Edge は音声認識にマイクを渡せる。渡せないブラウザでは既定のマイク）
const MIC_KEY = "uew-mic";
let micTrack = null;
const stopMic = () => { micTrack?.stop(); micTrack = null; };
async function startWithMic(r) {
  const id = localStorage.getItem(MIC_KEY);
  stopMic();
  if (id && navigator.mediaDevices?.getUserMedia) {
    try { micTrack = (await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id } } })).getAudioTracks()[0]; }
    catch { $("status").textContent = "選んだマイクが見つからないので、既定のマイクで聞きます（設定で選び直せます）。"; }
  }
  if (rec !== r) { stopMic(); return; } // 待っている間に止められた
  await startVoice();
  if (rec !== r) { discardVoice(); return; }
  const end = r.onend; r.onend = e => { stopMic(); voiceDone = r._again ? (discardVoice(), Promise.resolve()) : finishVoice(); end?.(e); };
  try { micTrack ? r.start(micTrack) : r.start(); }
  catch (e) { stopMic(); discardVoice(); rec = null; tstate.listening = false; $("status").textContent = "音声認識を始められません：" + e.message; renderCard(); }
}

document.addEventListener("pointerdown", () => { userActed = true; }, { capture: true, once: true });
// 🔁 もう一度：今の問題を最初から流す（止まっていればスタート）
function replayTest() {
  cancelAuto(); stopListening(true); paused = false; resumeFn = null; $("status").textContent = ""; started = true; renderTestControls();
  if (autoShadow() && tstate.auto) { Object.assign(tstate, { open: false, result: null, auto: false, interim: "" }); renderCard(); } // 自動の判定のあとなら、もう一度言い直す
  speakPrompt();
}
// ⏸ 一時停止 / ▶ 再開（音声はその場で。自動のシャドーイングは区切りで止める）
function togglePause() {
  if (paused) { // 再開
    paused = false; const fn = resumeFn; resumeFn = null; $("status").textContent = "";
    if (fn) fn(); else if (player.once.src && player.once.paused && player.once.currentTime > 0 && !player.once.ended) player.once.play().catch(() => {});
    window.speechSynthesis?.resume(); renderTestControls(); return;
  }
  paused = true;
  if (!autoShadow() || !rec) { if (!player.once.paused && !autoShadow()) player.once.pause(); window.speechSynthesis?.pause(); } // 音声はその場で止める（自動のシャドーイングは流れ終わるまで待つ）
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; const it = player.current; holdOr(() => { if (player.current === it && tstate.result) judge(tstate.result.ok); }); }
  else $("status").textContent = autoShadow() && (rec || !player.once.paused) ? "⏸ 区切りのいいところで止めます…" : "";
  renderTestControls(); renderKnownBtn();
}
// ▶ ボタン：学習と同じく、押すたびに 再生 ⇔ 一時停止（止まっていればスタート）
$("t-replay").onclick = () => { if (choosing()) { const a = player.once; if (!a.paused && !a.ended) a.pause(); else if (onceItem === player.current && a.currentTime > 0 && !a.ended) a.play().catch(() => {}); else playTest(player.current, "en"); return; } if (!started) replayTest(); else togglePause(); };
// 止める：流れている音・録音・自動で次へ進む流れを、すべて止める（学習・テストの切り替えなどで使う）
function stopTest() {
  paused = false; resumeFn = null; started = false;
  cancelAuto(); stopListening(true); player.pause(); window.speechSynthesis?.cancel();
  tstate.listening = false; tstate.autoUntil = 0; renderCard();
  $("status").textContent = autoShadow() ? "止めました。" : "止めました。";
}
$("t-hint").onclick = () => { tstate.hint = true; renderCard(); };
$("t-mic").onclick = () => listen();
$("t-known").onclick = () => { const it = player.current; if (!it) return; const k = keyOf(it), on = !isKnown(k); setKnown(k, on); $("status").textContent = on ? "完全に覚えた、にしました（「範囲」→「まだ覚えていないもの」で出なくなります）。" : "覚えたを外しました。"; renderCard(); renderSummary(); };
$("t-right").onclick = () => judge(true);
$("t-wrong").onclick = () => judge(false);
// ⏮：問題を流してから2秒たっていればこの問題をもう一度、すぐなら前の問題へ
$("t-prev").onclick = () => { if (started && Date.now() - promptAt > 2000) replayTest(); else player.go(-1); };
$("t-next").onclick = () => player.go(1);
$("study").onclick = e => {
  started = false; paused = false; resumeFn = null; cancelAuto(); $("status").textContent = "";
  const v = e.target.dataset?.v;
  if (!v || v === ui.study) return;
  player.stop(); stopListening(true);
  ui.study = v; saveUi(); renderControls(); reload();
};
player.addEventListener("state", () => {
  renderControls();
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = player.playing ? "playing" : "paused";
});
let enKey = null;
const loopCounted = new Set(); // 🔂 これだけ で、もう数えた項目
// 手で前へ・次へ・位置を変えたときは、途中だった英語を「聞いた」に数えない
for (const m of ["go", "jump", "stop", "pause"]) { const orig = player[m].bind(player); player[m] = (...a) => { enKey = null; return orig(...a); }; }
player.addEventListener("step", e => {
  // 聞いた回数は、英語が最後まで流れて次へ移ったときだけ数える（途中で止めた・飛ばしたものは数えない）
  // 🔂 これだけ のくり返し中は、その項目を1回だけ数える（何度流しても +1）
  if (step === "en" && e.detail !== "en" && player.playing && enKey && !(settings.loopOne && loopCounted.has(enKey))) { addPlay(enKey); if (settings.loopOne) loopCounted.add(enKey); }
  if (e.detail === "en" && step !== "en") enKey = player.current ? keyOf(player.current) : null; // 英語が始まった項目（終わるころには次の項目に移っていることがある）
  step = e.detail;
  if (step === "ja" && settings.jaDisplay === "tap") revealed = true; // 日本語を読み上げたら表示する
  renderCard();
  $("status").textContent = step === "en" ? "英語" : step === "ja" ? "日本語" : "";
});
player.addEventListener("status", e => { $("status").textContent = e.detail; });
player.addEventListener("error", e => { $("status").textContent = e.detail; });

$("play").onclick = () => player.toggle();
// 再生モードのボタン（押すたびに切り替わる）：普通 → 🔂 この項目 → 🔁 レベル内 → 🔁 全部
//   普通：最後まで流して止まる / この項目：今の項目だけをくり返す（⏭ で次の項目をくり返す。聞いた回数は各項目1回だけ）
//   レベル内：今のレベルの最後まで行ったら、そのレベルの最初へ / 全部：最後まで行ったら最初へ
const IN_LV = isQuiz ? "100問内" : "レベル内";
const REPEAT = { off: "普通の再生", one: "この項目をくり返す", level: IN_LV + "でくり返す", all: "全部くり返す" };
const REPEAT_SHORT = { off: "普通", one: "この項目", level: IN_LV, all: "全部" };
// よくあるリピートの印：循環する矢印。この項目は中に「1」、レベル内は中に「Lv」。普通は薄い矢印
const repeatIcon = m => `<svg viewBox="0 0 32 24" width="40" height="30" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13V9a3 3 0 0 1 3-3h16"/><path d="M21 3l3 3-3 3"/><path d="M27 11v4a3 3 0 0 1-3 3H8"/><path d="M11 21l-3-3 3-3"/></g>${m === "one" ? `<text x="16" y="15.6" text-anchor="middle" font-size="10" font-weight="800" fill="currentColor">1</text>` : m === "level" ? `<text x="16" y="15.2" text-anchor="middle" font-size="${isQuiz ? 7 : 8.5}" font-weight="800" fill="currentColor">${isQuiz ? "100" : "Lv"}</text>` : ""}</svg>`;
function renderRepeat() { const m = repeatMode(); $("repeat").innerHTML = repeatIcon(m) + `<span>${REPEAT_SHORT[m]}</span>`; $("repeat").classList.toggle("on", m !== "off"); $("repeat").setAttribute("aria-label", "再生モード：" + REPEAT[m]); $("repeat").title = REPEAT[m] + "（押すたびに 普通 → この項目 → ${IN_LV} → 全部）"; }
const repeatMode = () => settings.loopOne ? "one" : settings.loopLevel ? "level" : settings.loop ? "all" : "off";
$("repeat").onclick = () => {
  const next = { off: "one", one: "level", level: "all", all: "off" }[repeatMode()];
  settings.loopOne = next === "one"; settings.loopLevel = next === "level"; settings.loop = next === "all";
  loopCounted.clear(); saveSettings(); renderRepeat(); player.settingsChanged();
  $("status").textContent = { off: "普通の再生：最後まで流して止まります。", one: "🔂 この項目だけをくり返します（聞いた回数は1回だけ）。⏭ で次の項目をくり返します。", level: isQuiz ? "🔁 今の100問の中でくり返します。" : "🔁 今のレベルの中でくり返します。", all: "🔁 最後まで行ったら最初に戻ります。" }[next];
};
renderRepeat();
// ⏮：流れ始めて2秒たっていれば今の項目を最初から、すぐなら前の項目へ（音楽アプリと同じ）
let enAt = 0;
player.addEventListener("step", e => { if (e.detail === "en") enAt = Date.now(); });
function learnPrev() { if (player.playing && Date.now() - enAt > 2000) player.jump(player.index, true); else player.go(-1); }
$("prev").onclick = learnPrev;
$("next").onclick = () => player.go(1);
// 範囲の外（淡い所）では動かない。濃い所の上だけで動く（つまみの幅ぶんの余裕あり）
$("pos-slider").oninput = e => {
  const g = +e.target.value, i = nearestInRange(g), slack = Math.max(1, Math.round(fullList().length * 0.012));
  const s = lvStarts.find(p => Math.abs(p - g) <= slack); // 区切りの縦棒（左端）の近く → そのレベルの最初
  if (s !== undefined) { const hit = posSorted.find(([p]) => p >= s); if (hit && lvOfFull(hit[0]) === lvOfFull(s)) { if (hit[1] !== player.index) player.jump(hit[1]); return; } }
  if (Math.abs(posAll[i] - g) > slack) { e.target.value = posAll[player.index] ?? 0; return; }
  if (i !== player.index) player.jump(i);
};
$("pos-slider").onchange = e => { e.target.value = posAll[player.index] ?? 0; }; // 離したら、つまみを今の項目の所へ
// レベルの先頭へ・次のレベルへ（今の範囲の中で。範囲がひとつのレベルなら、範囲を次のレベルに変える）
const levelOf = it => it.kind === "sentence" ? lvOf(it.s.from) : it.w.level;
$("lv-top").onclick = () => {
  const items = player.items, cur = player.current; if (!cur) return;
  const lv = levelOf(cur); let i = player.index;
  while (i > 0 && levelOf(items[i - 1]) === lv) i--;
  if (i !== player.index) player.jump(i);
  $("status").textContent = `${lvName(lv)} の先頭です。`;
};
$("lv-prev").onclick = () => {
  const items = player.items, cur = player.current; if (!cur) return;
  const lv = levelOf(cur); let j = player.index;
  while (j > 0 && levelOf(items[j - 1]) === lv) j--; // 今のレベルの先頭
  if (j > 0) { const plv = levelOf(items[j - 1]); let i = j - 1; while (i > 0 && levelOf(items[i - 1]) === plv) i--; player.jump(i); $("status").textContent = `${lvName(plv)} の先頭です。`; return; }
  const f = ui[ui.mode];
  if (f.levels.length === 1 && f.levels[0] > 1) { player.stop(); f.levels = [f.levels[0] - 1]; f[idxField()] = 0; saveUi(); reload(); $("status").textContent = `範囲を${lvName(f.levels[0])} にしました。`; return; }
  $("status").textContent = `この範囲に、前の${isQuiz ? "100問" : "レベル"}はありません。`;
};
$("lv-next").onclick = () => {
  const items = player.items, cur = player.current; if (!cur) return;
  const lv = levelOf(cur), i = items.findIndex((it, j) => j > player.index && levelOf(it) > lv);
  if (i >= 0) { player.jump(i); $("status").textContent = `${lvName(levelOf(items[i]))} の先頭です。`; return; }
  const f = ui[ui.mode];
  if (f.levels.length === 1 && f.levels[0] < LEVELS) { player.stop(); f.levels = [f.levels[0] + 1]; f[idxField()] = 0; saveUi(); reload(); $("status").textContent = `範囲を${lvName(f.levels[0])} にしました。`; return; }
  $("status").textContent = `この範囲に、次の${isQuiz ? "100問" : "レベル"}はありません。`;
};
$("en-rate").oninput = e => { settings.enRate = +e.target.value; saveSettings(); renderControls(); syncSettingsForm(); };
$("en-rate").onchange = () => player.settingsChanged();
$("read-mode").onclick = e => { const v = e.target.dataset?.v; if (v && v !== settings.readMode) { settings.readMode = v; saveSettings(); renderControls(); player.settingsChanged(); } };
for (const b of document.querySelectorAll(".tabs button")) {
  b.onclick = () => { if (ui.mode === b.dataset.mode) return; player.stop(); started = false; cancelAuto(); ui.mode = b.dataset.mode; saveUi(); renderControls(); reload(); };
}
$("card").addEventListener("click", e => {
  if (e.target.closest("[data-open-data]")) { openData(); return; }
  const ck = e.target.closest("[data-check]");
  if (ck && player.current) { const k = keyOf(player.current); setKnown(k, !isKnown(k)); ck.setAttribute("aria-pressed", String(isKnown(k))); renderSummary(); return; }
  if (e.target.closest("[data-reveal]")) { reveal(); return; }
  const ch = e.target.closest("[data-choice]");
  if (ch && choosing()) { pickChoice(ch.dataset.choice); return; }
  const pw = e.target.closest("[data-play-word]");
  if (pw) { const w = data.wordByNo.get(+pw.dataset.playWord); if (w) player.playOnce({ kind: "word", w }, "en"); return; }
  if (e.target.closest("#ja") && settings.jaDisplay === "tap") { revealed = !revealed; renderCard(); }
});
document.addEventListener("keydown", e => {
  if (e.target.closest("input, select, textarea, dialog")) return;
  if (testing()) {
    if (e.key === "ArrowRight") player.go(1); else if (e.key === "ArrowLeft") player.go(-1);
    else if (choosing()) { // 4択：1〜4 か A〜D で選び、答えたあとは Enter で次へ・スペースで英文
      const a = AB["1234".indexOf(e.key)] || AB.find(x => x === e.key.toUpperCase());
      if (a && !e.ctrlKey && !e.metaKey) pickChoice(a);
      else if (tstate.open && e.key === "Enter" && !e.target.closest("button")) player.go(1);
      else if (tstate.open && e.key === " " && !e.target.closest("button")) { e.preventDefault(); $("t-replay").click(); }
    }
    else if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") { e.preventDefault(); reveal(); }
    else if (e.key === "o" || e.key === "1") judge(true); else if (e.key === "x" || e.key === "2") judge(false);
    return;
  }
  if (e.key === " ") { e.preventDefault(); player.toggle(); }
  else if (e.key === "ArrowRight") player.go(1);
  else if (e.key === "ArrowLeft") player.go(-1);
  else if (e.key === "ArrowDown" || e.key === "Enter") { revealed = true; renderCard(); }
});
// スワイプで前後
let touchX = null;
$("card").addEventListener("touchstart", e => { touchX = e.touches[0].clientX; }, { passive: true });
$("card").addEventListener("touchend", e => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX; touchX = null;
  if (Math.abs(dx) > 60) player.go(dx < 0 ? 1 : -1);
});


// ---- 学習の記録の同期（Google Drive。iPhone・iPad・Windows で同じ記録を使う） ----
// Google の許可は画面を開くたびに1回必要（「同期する」を押す）。許可のあとは、記録が変わるたびに自動で同期する
let syncing = false, syncAgain = false, syncTimer = null, lastSync = null, syncErr = "";
// 前回の同期のあとに変えた記録があるか（画面を閉じても分かるよう、同期した時刻を残す）
let unsent = Object.values(allProgress()).some(r => Math.max(r.u || 0, r.pt || 0, r.pe || 0) > +(localStorage.getItem(BOOK + "-progress-synced") || 0));
const clientIdNow = () => localStorage.getItem(CLIENT_KEY) || "";
function renderSync() {
  const b = $("sync"), ok = hasToken(clientIdNow());
  b.textContent = syncing ? "同期中…" : syncErr ? "同期エラー" : ok && lastSync
    ? "同期済み " + lastSync.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : unsent ? "同期（未送信）" : "同期する";
  b.classList.toggle("need", !ok && !syncing);
  b.classList.toggle("err", !!syncErr && !syncing);
  b.title = syncErr || "覚えたチェックとテストの記録を、iPhone・iPad・Windows で共有します";
}
async function syncNow(interactive) {
  const cid = clientIdNow();
  if (!cid) { if (interactive) { openData(); $("d-status").textContent = "記録の同期には、Google の OAuth クライアント ID が必要です。"; } return; }
  if (!interactive && !hasToken(cid)) { renderSync(); return; } // 許可の画面は、押したときだけ出す
  if (syncing) { syncAgain = true; return; }
  syncing = true; syncErr = ""; renderSync();
  const before = unsent, startedAt = Date.now(); unsent = false;
  try {
    const token = await authorize(cid);
    const merged = await syncProgress(token, allProgress(), mergeProgress);
    if (applyMerged(merged)) { renderCard(); renderSummary(); }
    if (applyExplain(await syncExplain(token, allExplain(), mergeExplain))) renderCard();
    lastSync = new Date(); localStorage.setItem(BOOK + "-progress-synced", String(startedAt));
  } catch (e) {
    unsent ||= before; syncErr = e.message;
    $("status").textContent = "記録の同期：" + e.message;
  } finally {
    syncing = false; renderSync();
    if (syncAgain) { syncAgain = false; syncNow(false); }
  }
}
let syncDue = 0;
const scheduleSync = kind => {
  unsent = true; renderSync();
  if (kind === "play") renderCard(); // 聞いた回数の表示を更新
  const due = Date.now() + (kind === "play" ? 60000 : 3000); // 聞いた回数は1分ごとにまとめて送る
  if (syncTimer && syncDue <= due) return;
  clearTimeout(syncTimer); syncDue = due;
  syncTimer = setTimeout(() => { syncTimer = null; syncNow(false); }, due - Date.now());
};
onProgressChange(scheduleSync);
onExplainChange(() => scheduleSync("edit"));
document.addEventListener("visibilitychange", () => {
  // 閉じる・切り替えるときは送り、戻ってきたときはほかの端末の記録を読む
  if (document.visibilityState === "hidden" ? unsent : true) syncNow(false);
});
$("sync").onclick = () => syncNow(true);

// ---- 文構造の解説。作った解説は保存し、Drive で全端末共通にする ----
//   ChatGPT（Web）：問い合わせ文をコピーして ChatGPT を開く → 答えを貼り付けて保存（無料）
//   OpenAI API：API キーがあれば自動で作る（有料）
//   読み上げ：端末の音声合成（無料）
const EX_NAME = isQuiz ? "解説" : "文の構造の解説";
let exBusy = null;      // API で問い合わせ中の例文 ID
let exPasting = null;   // 答えの貼り付け欄を開いている例文 ID
let exDraft = "";       // 貼り付け欄の中身（画面を描き直しても消えないように）
let exPlaying = null;   // 読み上げ中の例文 ID
function explainBlock(s) {
  const ex = getExplain(s.id); // 何度でも ChatGPT に聞き直せる（貼り付けて保存すると、新しい答えで上書き）
  if (exBusy === s.id) return `<div class="explain"><p class="hint">AI に文の構造を問い合わせています…（10〜30秒）</p></div>`;
  const paste = exPasting === s.id ? `
    <div class="ex-paste">
      <p class="hint">ChatGPT に問い合わせ文を送りました（送られていなければ、コピーしてあるので貼り付けて送ってください）。答えをコピーして、ここに貼り付けて「保存」を押してください。${getExplain(s.id) ? "保存すると、今の解説は新しい答えに置き換わります。" : ""}</p>
      <textarea id="ex-draft" rows="8" placeholder="ChatGPT の答えをここに貼り付け">${esc(exDraft)}</textarea>
      <div class="ex-tools"><button type="button" class="ex-btn" data-ex-clip>📋 コピーした答えを貼り付け</button>
      <button type="button" class="ex-btn" data-ex-save>保存</button><button type="button" class="ex-btn sub" data-ex-cancel>やめる</button>
      <button type="button" class="ex-btn sub" data-ex-copy>問い合わせ文をもう一度コピー</button></div>
    </div>` : "";
  const ask = `<button type="button" class="ex-btn" data-ex-web>💬 ChatGPT に${ex ? "もう一度" : ""}聞く（無料）</button>${hasOpenAI() ? `<button type="button" class="ex-btn sub" data-ex-make>⚡ API で自動作成</button>` : ""}`;
  // 解説（単語・フレーズ・訳を含む）は「文の構造の解説を見る」で開く。「日本語を見る」は例文の訳だけ
  const hideBtn = ""; // 閉じるは開いた部分の先頭にある（renderSentence）
  if ((settings.jaDisplay !== "always" || testing()) && !exOpen) return `<div class="explain"><div class="ex-tools"><button type="button" class="ex-btn" data-ex-show>📖 ${EX_NAME}を見る</button>${ask}</div>${paste}</div>`;
  if (!ex) return `<div class="explain"><div class="ex-tools">${ask}<span class="hint">${isQuiz ? "ChatGPT の解説" : "文の構造の解説"}はまだありません</span>${hideBtn}</div>${paste}</div>`;
  const body = esc(ex.display).replace(/【([^】]+)】/g, "<b>【$1】</b>").replace(/\n/g, "<br>");
  return `<div class="explain">
    <h3>${isQuiz ? "ChatGPT の解説" : "文の構造（解説）"}</h3>
    <div class="ex-body">${body}</div>
    <div class="ex-tools"><button type="button" class="ex-btn" data-ex-play>${exPlaying === s.id ? "■ 止める" : "🔊 解説を聞く"}</button>
    ${ask}
    <span class="hint">${esc(ex.model || "")}・${new Date(ex.at).toLocaleDateString("ja-JP")}</span>${hideBtn}</div>
    ${paste}
  </div>`;
}
const saveExplain = (s, ex) => putExplain(s.id, { ...ex, lv: lvOf(s.from) });
async function makeExplain(s) {
  if (exBusy) return;
  exBusy = s.id; renderCard();
  try { saveExplain(s, await explainSentence(s)); exPasting = null; }
  catch (e) { $("status").textContent = e.message; }
  finally { exBusy = null; renderCard(); }
}
async function copyPrompt(s) {
  try { await navigator.clipboard.writeText(webPrompt(s)); return true; } catch { return false; }
}
async function askWeb(s) {
  await copyPrompt(s);
  window.open("https://chatgpt.com/?q=" + encodeURIComponent(webPrompt(s)), "_blank", "noopener");
  if (exPasting !== s.id) exDraft = "";
  exPasting = s.id; renderCard();
}

// 読み上げ（端末の音声合成。日本語の声と英語の声を、文字の種類で切り替える）
const JA_VOICE = "uew-ja-voice";
const voices = () => (window.speechSynthesis?.getVoices() || []);
function pickVoice(lang) {
  const vs = voices().filter(v => v.lang.replace("_", "-").toLowerCase().startsWith(lang));
  if (lang === "ja") { const want = localStorage.getItem(JA_VOICE); const v = vs.find(v => v.name === want); if (v) return v; }
  return vs.find(v => /Enhanced|Premium|Siri|Natural|Neural|Online/i.test(v.name)) || vs.find(v => v.default) || vs[0] || null;
}
function speechOf(ex) {
  if (ex.speech) return ex.speech;
  const role = { S: "主語", V: "動詞", O: "目的語", O1: "目的語", O2: "目的語", C: "補語", M: "修飾語" };
  return ex.display.replace(/\[([^\]]+)\]\s*(O1|O2|S|V|O|C|M)\b/g, (m, w, r) => `${w}、${role[r]}。`)
    .replace(/【([^】]+)】/g, "$1。").replace(/^[・\-*]\s*/gm, "").replace(/\s*\+\s*/g, " と ").replace(/[*#`>]/g, "");
}
function playExplain(s) {
  const synth = window.speechSynthesis;
  if (!synth) { $("status").textContent = "この端末では読み上げを使えません。"; return; }
  if (exPlaying === s.id) { synth.cancel(); exPlaying = null; renderCard(); return; }
  const ex = getExplain(s.id); if (!ex) return;
  player.pause(); synth.cancel();
  const ja = pickVoice("ja"), en = pickVoice("en");
  // 文ごと・英語と日本語ごとに分けて読む（長い文を一度に渡すと途中で止まる端末があるため）
  const parts = [];
  for (const line of speechOf(ex).split(/(?<=[。！？\n])/)) {
    for (const seg of line.split(/([A-Za-z](?:[A-Za-z0-9'’.,\- ]*[A-Za-z0-9.])?)/)) {
      const t = seg.trim(); if (!t) continue;
      const isEn = /^[A-Za-z]/.test(t);
      const u = new SpeechSynthesisUtterance(t);
      u.lang = isEn ? "en-US" : "ja-JP"; const v = isEn ? en : ja; if (v) u.voice = v;
      u.rate = isEn ? settings.enRate : settings.jaRate;
      parts.push(u);
    }
  }
  if (!parts.length) return;
  parts.at(-1).onend = () => { if (exPlaying === s.id) { exPlaying = null; renderCard(); } };
  exPlaying = s.id; renderCard();
  for (const u of parts) synth.speak(u);
}

$("card").addEventListener("input", e => { if (e.target.id === "ex-draft") exDraft = e.target.value; });
$("card").addEventListener("click", async e => {
  const s = player.current?.kind === "sentence" ? player.current.s : null;
  if (!s) return;
  if (e.target.closest("[data-ex-show]")) { exOpen = true; renderCard(); }
  else if (e.target.closest("[data-ex-hide]")) { exOpen = false; renderCard(); }
  else if (e.target.closest("[data-ex-web]")) askWeb(s);
  else if (e.target.closest("[data-ex-make]")) makeExplain(s);
  else if (e.target.closest("[data-ex-cancel]")) { exPasting = null; renderCard(); }
  else if (e.target.closest("[data-ex-copy]")) $("status").textContent = await copyPrompt(s) ? "問い合わせ文をコピーしました。" : "コピーできませんでした。";
  else if (e.target.closest("[data-ex-clip]")) {
    try { exDraft = await navigator.clipboard.readText(); renderCard(); }
    catch { $("status").textContent = "貼り付けられませんでした。欄を長押しして「ペースト」してください。"; }
  }
  else if (e.target.closest("[data-ex-save]")) {
    const text = exDraft.trim();
    if (text.length < 20) { $("status").textContent = "ChatGPT の答えを貼り付けてから保存してください。"; return; }
    saveExplain(s, { display: text, model: "ChatGPT", at: Date.now() });
    exPasting = null; exDraft = ""; exOpen = true; renderCard();
    $("status").textContent = "解説を保存しました（「同期する」でほかの端末にも共有されます）。";
  }
  else if (e.target.closest("[data-ex-play]")) playExplain(s);
});
player.addEventListener("card", () => {
  if (exPlaying) { window.speechSynthesis?.cancel(); exPlaying = null; }
  if (exPasting && player.current?.s?.id !== exPasting) exPasting = null;
});

// ---- OCR の誤りの記録（全端末共通。一覧をコピーしてデータを直すのに使う） ----
let errEditing = null, errDraft = "";
function errBlock(item) {
  const k = keyOf(item), note = errNote(k);
  if (errEditing === k) return `<div class="err-edit">
      <input type="text" id="err-note" value="${esc(errDraft)}" placeholder="どこが違うか（例：hve → have、訳の「…」が抜けている）">
      <button type="button" class="ex-btn" data-err-save>保存</button>
      ${note != null ? `<button type="button" class="ex-btn sub" data-err-del>記録を消す</button>` : `<button type="button" class="ex-btn sub" data-err-cancel>やめる</button>`}
    </div>`;
  if (note == null) return "";
  return `<div class="err-note" data-err>⚠ 誤り：${esc(note || "（メモなし）")}</div>`;
}
$("card").addEventListener("input", e => { if (e.target.id === "err-note") errDraft = e.target.value; });
$("card").addEventListener("keydown", e => { if (e.target.id === "err-note" && e.key === "Enter") { e.preventDefault(); $("card").querySelector("[data-err-save]")?.click(); } });
$("card").addEventListener("click", e => {
  const it = player.current; if (!it) return;
  const k = keyOf(it);
  if (e.target.closest("[data-err]")) {
    if (errEditing === k) { errEditing = null; renderCard(); return; }
    errEditing = k; errDraft = errNote(k) || ""; renderCard(); $("err-note")?.focus();
  } else if (e.target.closest("[data-err-save]")) {
    setErr(k, errDraft.trim()); errEditing = null; renderCard(); renderSummary();
    $("status").textContent = "誤りを記録しました。";
  } else if (e.target.closest("[data-err-del]")) {
    setErr(k, null); errEditing = null; renderCard(); renderSummary();
  } else if (e.target.closest("[data-err-cancel]")) { errEditing = null; renderCard(); }
});
player.addEventListener("card", () => { errEditing = null; });

// 誤りの一覧（コピーして、データを直すときに使う）
function errReport() {
  const lines = [];
  for (const [k, note] of errList().sort((a, b) => a[0].localeCompare(b[0]))) {
    if (k[0] === "s") {
      const s = data?.sentenceById.get(k.slice(1));
      lines.push(`[${BOOK === "goi" ? "問題" : isQuiz ? "本冊" : "例文"} ${k.slice(1)}] ${s ? s.en + " ／ " + s.ja : ""}\n  メモ: ${note || "（なし）"}`);
    } else {
      const w = data?.wordByNo.get(+k.slice(1));
      lines.push(`[単語 ${k.slice(1).padStart(5, "0")}] ${w ? w.word + " ／ " + w.senses.map(x => (x.pos ? x.pos + " " : "") + x.text).join("；") : ""}\n  メモ: ${note || "（なし）"}`);
    }
  }
  return lines.length ? `OCR の誤り ${lines.length} 件\n\n` + lines.join("\n") : "";
}
$("d-errs").onclick = async () => {
  const text = errReport();
  const out = $("d-errs-out");
  if (!text) { out.hidden = false; out.textContent = "記録した誤りはありません（「同期する」を押すと、ほかの端末で記録した分も入ります）。"; return; }
  out.hidden = false; out.textContent = text;
  try { await navigator.clipboard.writeText(text); $("d-errs").textContent = "コピーしました"; }
  catch { $("d-errs").textContent = "コピーできません（下を選んでコピーしてください）"; }
  setTimeout(() => { $("d-errs").textContent = "OCR の誤りの一覧をコピー"; }, 2500);
};
// ---- 範囲ダイアログ ----
function syncRangeForm() {
  const f = ui[ui.mode];
  for (const c of $("r-levels").querySelectorAll("input")) c.checked = f.levels.includes(+c.value);
  $("r-from").value = f.from; $("r-to").value = f.to;
  $("r-known").value = f.known || "";   $("r-category").value = f.category || ""; $("r-toeic").checked = !!f.toeic; $("r-ps").checked = !!f.ps; $("r-shuffle").checked = !!f.shuffle; $("r-knock").checked = !!f.knock;
}
$("range-summary").onclick = () => openSettings("range"); // 上の範囲の表示を押しても開く
for (const id of ["r-levels", "r-from", "r-to", "r-category", "r-toeic", "r-ps", "r-known", "r-shuffle", "r-knock"]) {
  $(id).addEventListener("change", () => {
    const f = ui[ui.mode];
    f.levels = [...$("r-levels").querySelectorAll("input:checked")].map(c => +c.value); f.from = $("r-from").value; f.to = $("r-to").value; f.known = $("r-known").value;
    if (ui.mode === "sentence") f.category = $("r-category").value;
    else { f.toeic = $("r-toeic").checked; f.ps = $("r-ps").checked; }
    if (f.shuffle !== $("r-shuffle").checked) { f.shuffle = $("r-shuffle").checked; f.seed = Date.now() % 1e9; }
    f.knock = $("r-knock").checked;
    f.index = 0; f.tindex = 0; saveUi(); reload(false);
  });
}

// ---- 設定ダイアログ ----
function syncSettingsForm() {
  $("s-en-rate").value = settings.enRate; $("s-en-rate-out").textContent = settings.enRate.toFixed(1) + "×";
  $("s-ja-rate").value = settings.jaRate; $("s-ja-rate-out").textContent = settings.jaRate.toFixed(1) + "×";
  $("s-gap").value = settings.gapEnJa; $("s-interval").value = settings.interval; $("s-repeat").value = settings.repeat;
  $("s-continuous").checked = settings.continuous;
  $("s-take").value = String(settings.sentenceTake); $("s-ja-scope").value = settings.wordJaScope;
  $("s-ja-display").value = settings.jaDisplay; $("s-bold").checked = settings.bold;
  $("s-openai-key").value = localStorage.getItem(OPENAI_KEY) || ""; $("s-openai-model").value = localStorage.getItem(OPENAI_MODEL) || ""; $("s-openai-model").placeholder = DEFAULT_MODEL; fillJaVoices();
$("s-shadow-hide-en").checked = settings.shadowHideEn; $("s-my-voice").checked = settings.myVoice; $("s-test-speak").checked = settings.testSpeak; $("s-test-autocheck").checked = settings.testAutoCheck; $("s-shadow-button").checked = settings.shadowButton; $("s-shadow-factor").value = settings.shadowFactor;
}
let lastTab = "range";
function openSettings(tab = lastTab) {
  syncSettingsForm(); syncRangeForm(); fillMics(); $("s-version").textContent = APP_VERSION; prepData();
  showTab("settings-dialog", tab);
  if (!$("settings-dialog").open) $("settings-dialog").showModal();
}
$("open-settings").onclick = () => openSettings();
const num = (v, lo, hi, d) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
$("settings-dialog").addEventListener("input", () => {
  settings.enRate = +$("s-en-rate").value; settings.jaRate = +$("s-ja-rate").value;
  settings.gapEnJa = num($("s-gap").value, 0, 60, settings.gapEnJa);
  settings.interval = num($("s-interval").value, 0, 120, settings.interval);
  settings.repeat = Math.round(num($("s-repeat").value, 1, 10, settings.repeat));
  settings.continuous = $("s-continuous").checked;
  settings.sentenceTake = +$("s-take").value; settings.wordJaScope = $("s-ja-scope").value;
  settings.jaDisplay = $("s-ja-display").value; settings.bold = $("s-bold").checked;
settings.shadowHideEn = $("s-shadow-hide-en").checked; settings.myVoice = $("s-my-voice").checked; settings.testSpeak = $("s-test-speak").checked; settings.testAutoCheck = $("s-test-autocheck").checked; settings.shadowButton = $("s-shadow-button").checked; settings.shadowFactor = Math.min(5, Math.max(1, parseFloat($("s-shadow-factor").value) || 1.5));
  saveSettings();
  $("s-en-rate-out").textContent = settings.enRate.toFixed(1) + "×";
  $("s-ja-rate-out").textContent = settings.jaRate.toFixed(1) + "×";
  renderControls(); renderCard();
});
// 音声に関わる設定は、入力が確定したら（スライダーを離したら）作り直す
$("settings-dialog").addEventListener("change", e => {
  if (/^(d|r|ls|lc|m)-/.test(e.target.id)) return; // データ・範囲・一覧・音楽の欄は英語の再生の設定ではない
  if (!["s-ja-display", "s-bold", "s-test-speak", "s-test-autocheck", "s-shadow-button", "s-shadow-factor", "s-my-voice", "s-shadow-hide-en", "s-openai-key", "s-openai-model", "s-ja-voice", "s-mic"].includes(e.target.id)) player.settingsChanged();
});

// ---- データ（Google Drive）ダイアログ ----
const fmtMB = n => (n / 1048576).toFixed(0) + "MB";
function renderDevice() {
  renderDataBook();
  const st = deviceState();
  if (data?.dev && !st) { $("d-device").textContent = "開発用サーバーの dist / Sounds を使っています（端末には保存していません）。"; return; }
  if (!st) { $("d-device").textContent = "まだ取り込んでいません。"; return; }
  const packs = Object.values(st.packs || {});
  const lv = [...new Set(packs.filter(p => p.kind === "en").map(p => p.level))].sort((a, b) => a - b);
  const size = packs.reduce((a, p) => a + p.size, 0);
  $("d-device").textContent = `取り込み済み: ${isQuiz ? `問題 ${data?.sentences.length || 0}` : lv.length ? "レベル " + lv.join("・") : "音声なし"}（音声 ${fmtMB(size)}）／データ作成 ${st.built ? new Date(st.built).toLocaleString("ja-JP") : "-"}`;
}
function prepData() {
  $("d-client").value = localStorage.getItem(CLIENT_KEY) || "";
  $("d-version").textContent = APP_VERSION;
  // フォルダを選べない端末（iPhone / iPad）ではアップロード欄を出さない
  $("d-upload-box").hidden = !("webkitdirectory" in document.createElement("input")) || /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  renderDevice();
}
function openData() { openSettings("data"); }
$("d-client").addEventListener("change", () => localStorage.setItem(CLIENT_KEY, $("d-client").value.trim()));

let busy = false;
async function runDrive(action) {
  if (busy) return;
  const clientId = $("d-client").value.trim();
  if (!clientId.endsWith(".apps.googleusercontent.com")) { $("d-status").textContent = "Google の OAuth クライアント ID を入力してください。"; $("d-client").focus(); return; }
  localStorage.setItem(CLIENT_KEY, clientId);
  busy = true;
  for (const id of ["d-download", "d-upload", "d-clear", "d-check"]) $(id).disabled = true;
  progressHere(); const bar = $("d-progress"); bar.hidden = false; bar.value = 0;
  const progress = (text, ratio) => { $("d-status").textContent = text; if (ratio != null) bar.value = ratio; };
  try {
    progress("Google に接続中…");
    const token = await authorize(clientId);
    progress(await action(token, progress), 1);
    syncNow(false);
  } catch (e) {
    $("d-status").textContent = e.message;
    // 接続テストで見られるよう、最後のエラーを覚えておく（直前の進み具合の表示も添える）
    localStorage.setItem("uew-last-error", JSON.stringify({ at: new Date().toLocaleString("ja-JP"), name: e.name, message: e.message, status: e.status || "" }));
  } finally {
    busy = false; bar.hidden = true;
    $("d-clear").disabled = false; renderRemote();
    for (const el of document.querySelectorAll(".pick-slot")) renderSlot(el);
    renderDevice();
  }
}
$("d-test").onclick = async () => {
  if (busy) return;
  busy = true; $("d-test").disabled = true;
  const out = $("d-diag"); out.hidden = false; out.textContent = ""; $("d-copy").hidden = true;
  const log = line => { out.textContent += line + "\n"; out.scrollTop = out.scrollHeight; };
  const clientId = $("d-client").value.trim();
  if (clientId) localStorage.setItem(CLIENT_KEY, clientId);
  try {
    const last = localStorage.getItem("uew-last-error");
    if (last) { const e = JSON.parse(last); log(`前回のエラー（${e.at}）: ${e.name} ${e.status} ${e.message}`); }
    log(`アプリの版: ${APP_VERSION}`);
    log(`選んだファイル: dist ${picked["a-dist"].length} 件 / Sounds ${picked["a-sounds"].length} 件`);
    await diagnose(clientId, log, [...picked["a-dist"], ...picked["a-sounds"]]);
  } catch (e) { log("NG  予期しないエラー：" + e.name + " " + e.message); }
  finally { busy = false; $("d-test").disabled = false; $("d-copy").hidden = false; }
};
$("d-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("d-diag").textContent); $("d-copy").textContent = "コピーしました"; }
  catch { $("d-copy").textContent = "コピーできません（選んでコピーしてください）"; }
  setTimeout(() => { $("d-copy").textContent = "結果をコピー"; }, 2000);
};
$("d-download").onclick = () => runDrive(async (token, progress) => {
  player.stop();
  const v = $("d-levels").value;
  const levels = v ? (([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))(v.split("-").map(Number)) : null;
  const msg = await downloadToDevice(token, progress, levels);
  setRemote(true);
  const r = await (await caches.open(STORE)).match(dataKey);
  data = setData(await r.json());
  setupFilters(); reload();
  return msg;
});
$("d-upload").onclick = () => runDrive(async (token, progress) => {
  const msg = await uploadFromPc(token, picked["a-dist"], picked["a-sounds"], progress);
  setRemote(true); return msg;
});
$("d-clear").onclick = async () => {
  if (!confirm(`この端末に保存した「${BOOK_NAME}」のデータと音声を消します。Google Drive のデータは消えません。よろしいですか？`)) return;
  player.stop();
  await clearDevice();
  location.reload();
};

function setupFilters() {
  $("r-category").length = 1;
  $("r-levels").innerHTML = ALL_LV().map(i => `<label title="${(i - 1) * UNIT + 1}〜${i * UNIT}"><input type="checkbox" id="r-lv-${i}" value="${i}"> ${isQuiz ? lvShort(i) + "〜" : i}</label>`).join("");
  for (const c of data.categories) $("r-category").insertAdjacentHTML("beforeend", `<option>${esc(c)}</option>`);
}

// ---- 起動 ----
(async () => {
  renderControls();
  renderSync();
  if ("serviceWorker" in navigator) {
    // 新しい sw.js に替わったら、新しいファイルで画面を一度だけ読み直す（すでに制御されていた場合のみ）
    const had = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => r.update()).catch(() => {});
  }
  data = await loadData();
  const again = sessionStorage.getItem(OPEN_DATA); sessionStorage.removeItem(OPEN_DATA);
  if (!data) { renderCard(); renderSummary(); if (again) openSettings("data"); return; }
  setupFilters();
  reload();
  if (again) openSettings("data");
})();
$("s-reset-plays").onclick = () => {
  if (!confirm("すべての単語・例文の「聞いた回数」を 0 に戻します。同期すると、ほかの端末の回数も 0 になります。覚えたチェックとテストの記録は残ります。よろしいですか？")) return;
  resetPlays(); renderCard();
  $("status").textContent = "聞いた回数をリセットしました。";
};
for (const [id, k] of [["s-openai-key", OPENAI_KEY], ["s-openai-model", OPENAI_MODEL], ["s-ja-voice", JA_VOICE]]) {
  $(id).addEventListener("change", () => { const v = $(id).value.trim(); if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); });
}
// 解説を読む日本語の声（端末に入っている声から選ぶ）
function fillJaVoices() {
  const sel = $("s-ja-voice"), want = localStorage.getItem(JA_VOICE) || "";
  const vs = voices().filter(v => v.lang.replace("_", "-").toLowerCase().startsWith("ja"));
  sel.innerHTML = `<option value="">おまかせ</option>` + vs.map(v => `<option>${esc(v.name)}</option>`).join("");
  sel.value = vs.some(v => v.name === want) ? want : "";
}
window.speechSynthesis?.addEventListener?.("voiceschanged", () => { if ($("settings-dialog").open) fillJaVoices(); });
$("s-ja-voice-test").onclick = () => {
  const s = window.speechSynthesis; if (!s) return;
  s.cancel(); const u = new SpeechSynthesisUtterance("主語は I、動詞は have です。"); const v = pickVoice("ja");
  u.lang = "ja-JP"; if (v) u.voice = v; u.rate = settings.jaRate; s.speak(u);
};
// 出題のしかた（画面上部。テストのときだけ出る）
$("test-dir").onclick = e => {
  started = false; paused = false; resumeFn = null; cancelAuto(); $("status").textContent = "";
  const v = e.target.dataset?.v;
  if (!v || v === settings.testDir) return;
  settings.testDir = v; saveSettings();
  stopListening(true); player.pause();
  tstate = { open: false, hint: false, listening: false, result: null, interim: "", typed: "" };
  renderControls(); renderCard();
};
// ディクテーションの入力欄（Enter で答え合わせ。Shift+Enter で改行）
$("card").addEventListener("input", e => { if (e.target.id === "dict-input") tstate.typed = e.target.value; });
$("card").addEventListener("keydown", e => {
  if (e.target.id === "dict-input" && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); reveal(); }
});

// ---- 成績・苦手（テストの記録から） ----
const pct = (c, x) => c + x ? Math.round(c / (c + x) * 100) + "%" : "-";
function statsHtml() {
  const P = allProgress();
  const items = [...data.sentences.map(s => ({ kind: "sentence", s })), ...data.words.map(w => ({ kind: "word", w }))];
  const byMode = {}, byLevel = {}, byCat = {}, weak = [], missed = {};
  for (const it of items) {
    const k = keyOf(it), r = P[k];
    const lv = levelOf(it);
    const L = byLevel[lv] ||= { c: 0, x: 0, known: 0, n: 0 };
    L.n++; if (r?.k) L.known++;
    if (!r || !(r.c || r.x)) continue;
    L.c += r.c || 0; L.x += r.x || 0;
    for (const [m, [c, x]] of Object.entries(r.m || {})) { const M = byMode[m + "|" + it.kind] ||= { c: 0, x: 0, s: 0, n: 0 }; M.c += c; M.x += x; }
    for (const h of r.h || []) { const M = byMode[h[1] + "|" + it.kind]; if (M) { M.s += h[3]; M.n++; } }
    if (it.kind === "sentence") { const C = byCat[it.s.category] ||= { c: 0, x: 0 }; C.c += r.c || 0; C.x += r.x || 0; }
    if ((r.x || 0) > 0) weak.push({ it, k, c: r.c || 0, x: r.x || 0 });
    for (const [w, n] of Object.entries(r.mc || {})) missed[w] = (missed[w] || 0) + n;
  }
  const rows = (list, head) => `<table><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>${list.join("")}</table>`;
  const modeRows = Object.keys(MODE_NAME).flatMap(m => ["sentence", "word"].map(kind => {
    const M = byMode[m + "|" + kind]; if (!M) return "";
    return `<tr><td>${MODE_NAME[m]}</td><td>${isQuiz ? "問題" : kind === "sentence" ? "例文" : "単語"}</td><td>${M.c + M.x}</td><td>${pct(M.c, M.x)}</td><td>${M.n && kind === "sentence" && m !== "choice" ? Math.round(M.s / M.n) + "%" : "-"}</td></tr>`;
  })).filter(Boolean);
  const levelRows = Object.entries(byLevel).filter(([, L]) => L.c + L.x || L.known).sort((a, b) => a[0] - b[0])
    .map(([lv, L]) => `<tr><td>${lvName(+lv)}</td><td>${L.c + L.x}</td><td>${pct(L.c, L.x)}</td><td>${L.known}/${L.n}</td></tr>`);
  const catRows = Object.entries(byCat).filter(([cat, C]) => cat && C).filter(([, C]) => C.c + C.x >= 3).sort((a, b) => a[1].c / (a[1].c + a[1].x) - b[1].c / (b[1].c + b[1].x)).slice(0, 10)
    .map(([cat, C]) => `<tr><td>${esc(cat)}</td><td>${C.c + C.x}</td><td>${pct(C.c, C.x)}</td></tr>`);
  weak.sort((a, b) => (b.x - b.c) - (a.x - a.c) || b.x - a.x);
  const weakList = weak.slice(0, 20).map(({ it, k, c, x }) => {
    const label = it.kind === "sentence" ? `${it.s.id} ${it.s.en}` : `${String(it.w.no).padStart(5, "0")} ${it.w.word}`;
    return `<li><button type="button" class="linkish" data-goto="${k}">${esc(label)}</button> <span class="hint">○${c} ×${x}</span></li>`;
  });
  const SMALL = new Set("a an the to of in on at for by with and or but is are was were be am i you he she it we they my your his her its our their this that".split(" ")); // 小さな語は苦手の一覧から除く
  const missedList = Object.entries(missed).filter(([w]) => !SMALL.has(w)).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([w, n]) => `<span class="chip">${esc(w)} <b>×${n}</b></span>`);
  if (!modeRows.length) return `<p class="hint">まだテストの記録がありません。「テスト」で ○ × を付けると、ここに成績と苦手が出ます（記録は「同期する」で全端末共通）。</p>`;
  return `
    <h3>出題のしかた別</h3>${rows(modeRows, ["出題", "種類", "回答数", "正答率", "平均一致"])}
    <h3>${isQuiz ? "100問ごと" : "レベル別"}</h3>${rows(levelRows, [isQuiz ? "番号" : "レベル", "回答数", "正答率", "覚えた"])}
    ${catRows.length ? `<h3>正答率の低いカテゴリ（例文）</h3>${rows(catRows, ["カテゴリ", "回答数", "正答率"])}` : ""}
    <h3>苦手な${isQuiz ? "問題" : "例文・単語"}（× が多い順）</h3><ul class="weak">${weakList.join("") || "<li class='hint'>なし</li>"}</ul>
    ${missedList.length ? `<h3>よく言えない・書けない単語（シャドーイング・書き取り・日→英）</h3><div class="chips">${missedList.join("")}</div>` : ""}
    <p class="hint">苦手なものだけを練習するには「範囲」→「苦手なものだけ」を選んでください。</p>`;
}
function openRecords(tab = "stats") { if (data) openSettings(tab); }
// 苦手な項目を押したら、その項目を開く（今の範囲に無ければ、範囲を「すべて」に戻す）
$("st-body").addEventListener("click", e => { const b = e.target.closest("[data-goto]"); if (b) { $("settings-dialog").close(); gotoKey(b.dataset.goto); } });
function gotoKey(k) {
  const mode = k[0] === "s" ? "sentence" : "word";
  player.stop(); stopListening(true);
  if (ui.mode !== mode) { ui.mode = mode; renderControls(); }
  let items = buildItems(), i = items.findIndex(it => keyOf(it) === k);
  if (i < 0) {
    Object.assign(ui[mode], { levels: ALL_LV(), from: "", to: "", category: "", toeic: false, ps: false, known: "" });
    items = buildItems(); i = items.findIndex(it => keyOf(it) === k);
    $("status").textContent = "範囲を「すべて」に戻して開きました。";
  }
  ui[mode][idxField()] = Math.max(0, i); saveUi(); reload();
}
// マイクの一覧（名前は、マイクの使用を一度許可すると出る）
async function fillMics(ask = false) {
  const sel = $("s-mic"), want = localStorage.getItem(MIC_KEY) || "";
  if (!navigator.mediaDevices?.enumerateDevices) { sel.disabled = true; return; }
  try {
    if (ask) (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop());
    const mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
    sel.innerHTML = `<option value="">既定のマイク</option>` + mics.map((d, i) => `<option value="${esc(d.deviceId)}" title="${esc(d.label)}">${esc((d.label || "マイク " + (i + 1) + "（名前は「一覧を読み込む」で表示）").slice(0, 40))}</option>`).join("");
    sel.value = mics.some(d => d.deviceId === want) ? want : "";
    if (want && !mics.some(d => d.deviceId === want)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(want)}">（前に選んだマイク：今は見つかりません）</option>`), sel.value = want;
  } catch (e) { $("status").textContent = "マイクの一覧を読めません：" + e.message; }
}
$("s-mic").addEventListener("change", () => { const v = $("s-mic").value; if (v) localStorage.setItem(MIC_KEY, v); else localStorage.removeItem(MIC_KEY); });
$("s-mic-load").onclick = () => fillMics(true);

// ---- 状態の一覧（覚えたの取り消し・項目ごとの記録のクリア） ----
let lsShow = 200;
function listRows() {
  const P = allProgress(), kind = $("ls-kind").value, f = $("ls-filter").value, sort = $("ls-sort").value;
  const rows = [];
  for (const [k, r] of Object.entries(P)) {
    if (k === "_" || (kind && k[0] !== kind)) continue;
    const it = k[0] === "s" ? data.sentenceById?.get(k.slice(1)) && { kind: "sentence", s: data.sentenceById.get(k.slice(1)) } : data.wordByNo.get(+k.slice(1)) && { kind: "word", w: data.wordByNo.get(+k.slice(1)) };
    if (!it) continue;
    const n = plays(k), tested = (r.c || 0) + (r.x || 0) > 0;
    const ok = { any: r.k || tested || n || r.e != null, known: r.k, tested, weak: matchKnown(k, "weak"), wrong: r.r === 0, played: n > 0, err: r.e != null }[f];
    if (!ok) continue;
    rows.push({ k, it, r, n, at: Math.max(r.u || 0, r.pt || 0) });
  }
  if (sort === "new") rows.sort((a, b) => b.at - a.at);
  else if (sort === "x") rows.sort((a, b) => (b.r.x || 0) - (a.r.x || 0) || (a.r.c || 0) - (b.r.c || 0));
  else rows.sort((a, b) => a.k[0] !== b.k[0] ? (a.k[0] === "s" ? -1 : 1) : a.k[0] === "s" ? a.k.localeCompare(b.k) : +a.k.slice(1) - +b.k.slice(1));
  return rows;
}
function renderList() {
  const rows = listRows();
  $("ls-count").textContent = `${rows.length} 件`;
  $("ls-body").innerHTML = rows.slice(0, lsShow).map(({ k, it, r, n, at }) => {
    const label = it.kind === "sentence" ? `${it.s.id} ${it.s.en}` : `${String(it.w.no).padStart(5, "0")} ${it.w.word}`;
    const modes = Object.entries(r.m || {}).map(([m, [c, x]]) => `${MODE_NAME[m] || m} ○${c}×${x}`).join("・");
    return `<div class="ls-row" data-k="${k}">
      <label class="ls-known"><input type="checkbox" data-ls-known ${r.k ? "checked" : ""}> 覚えた</label>
      <button type="button" class="linkish ls-label" data-goto="${k}">${esc(label)}</button>
      <div class="ls-meta">テスト ○${r.c || 0} ×${r.x || 0} ・ 聞いた ${n}回${r.e != null ? " ・ ⚠ 誤り" : ""}${r.t ? `<br>最後のテスト: ${lastTest(r)}` : ""}${r.pt && n ? `<br>最後に聞いた: ${when(r.pt)}` : ""}${Object.keys(r.m || {}).length > 1 ? `<br>${modes}` : ""}</div>
      <button type="button" class="btn small" data-ls-clear>消す</button>
    </div>`;
  }).join("") + (rows.length > lsShow ? `<p><button type="button" class="btn" data-ls-more>さらに表示（残り ${rows.length - lsShow} 件）</button></p>` : "") || `<p class="hint">該当する項目はありません。</p>`;
}
// タブを開いたとき：成績・一覧はその時の記録で作る。開いたタブは次に開くときのために覚える
$("settings-dialog").addEventListener("tab", e => { lastTab = e.detail; if (e.detail === "stats" && data) $("st-body").innerHTML = statsHtml(); if (e.detail === "list" && data) { lsShow = 200; renderList(); } });
for (const id of ["ls-kind", "ls-filter", "ls-sort"]) $(id).addEventListener("change", () => { lsShow = 200; renderList(); });
$("ls-body").addEventListener("change", e => {
  if (!e.target.matches("[data-ls-known]")) return;
  const k = e.target.closest("[data-k]").dataset.k;
  setKnown(k, e.target.checked); renderSummary(); renderCard();
});
$("ls-body").addEventListener("click", e => {
  if (e.target.closest("[data-ls-more]")) { lsShow += 200; renderList(); return; }
  const row = e.target.closest("[data-k]"); if (!row) return;
  const k = row.dataset.k;
  if (e.target.closest("[data-goto]")) { $("settings-dialog").close(); gotoKey(k); return; }
  if (e.target.closest("[data-ls-clear]")) {
    const fl = clearFields(); if (!fl) return;
    const label = row.querySelector(".ls-label").textContent.slice(0, 40);
    if (!confirm(`「${label}」の ${fl.names} を消しますか？（全端末から消えます。元に戻せません）`)) return;
    clearItems([k], fl.fields); afterClear();
  }
});
const CLEAR_NAMES = { plays: "聞いた回数", test: "テストの成績", known: "覚えた", err: "OCR の誤り" };
function clearFields() {
  const fields = {}; for (const f of Object.keys(CLEAR_NAMES)) if ($("lc-" + f).checked) fields[f] = true;
  const names = Object.keys(fields).map(f => CLEAR_NAMES[f]).join("・");
  if (!names) { alert("消す記録を上でチェックしてください。"); return null; }
  return { fields, names };
}
function afterClear() { renderList(); renderSummary(); renderCard(); $("status").textContent = "記録を消しました。"; }
$("lc-all").onclick = () => {
  const fl = clearFields(); if (!fl) return;
  const keys = listRows().map(x => x.k);
  if (!keys.length) { alert("一覧に項目がありません。"); return; }
  if (!confirm(`一覧の ${keys.length} 件から ${fl.names} を消しますか？（全端末から消えます。元に戻せません）`)) return;
  clearItems(keys, fl.fields); afterClear();
};
// 直前の ○ × を取り消す（記録を押す前の状態に戻し、その問題へ戻る）
$("t-undo").onclick = () => {
  const j = lastJudge; if (!j) return;
  lastJudge = null; cancelAuto();
  restoreRec(j.k, j.prev);
  session[j.ok ? "c" : "x"] = Math.max(0, session[j.ok ? "c" : "x"] - 1);
  renderSummary();
  const i = player.items.findIndex(it => keyOf(it) === j.k);
  if (i >= 0 && i !== player.index) player.jump(i); else { if (choosing()) { player.once.pause(); Object.assign(tstate, { open: false, pick: undefined }); exOpen = false; } renderCard(); }
  $("status").textContent = `直前の ${j.ok ? "○" : "×"} を取り消しました。`;
};

// ---- 画面（ダイアログ）のタブ：上のタブで中身を切り替える。開くたびに先頭へ ----
function showTab(id, name) {
  const d = $(id);
  for (const b of d.querySelectorAll(".dlg-tabs [data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const p of d.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== name;
  d.dataset.tab = name; d.scrollTop = 0;
  d.dispatchEvent(new CustomEvent("tab", { detail: name }));
}
for (const t of document.querySelectorAll("dialog .dlg-tabs")) t.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) showTab(t.closest("dialog").id, b.dataset.tab); });

// 位置バーの下のレベル番号：押すと、そのレベルの最初（範囲内でいちばん早い項目）へ
$("lv-labels").addEventListener("click", e => {
  const b = e.target.closest("[data-lv-start]"); if (!b) return;
  const g = +b.dataset.lvStart, lv = +b.dataset.lv;
  // そのレベルで範囲に入っている、いちばん早い項目
  const end = (() => { const nx = b.nextElementSibling; return nx ? +nx.dataset.lvStart : Infinity; })();
  const hit = posSorted.find(([p]) => p >= g && p < end);
  if (hit) { player.jump(hit[1]); $("status").textContent = `${lvName(lv)} の最初です。`; }
  else $("status").textContent = `${lvName(lv)} は今の範囲に入っていません（設定の「範囲」でチェックすると選べます）。`; // 範囲の外へは動かない
});

// 範囲のレベルの表し方：全部なら「全レベル」、続いている所は「1〜3」、ほかは「・」でつなぐ
function fmtLevels(L) {
  const a = [...L].sort((x, y) => x - y);
  if (a.length === LEVELS) return isQuiz ? "全問" : "全レベル";
  if (!a.length) return isQuiz ? "範囲なし" : "レベルなし";
  if (isQuiz) { const out = []; let s = a[0]; a.forEach((x, i) => { if (a[i + 1] !== x + 1) { out.push(lvName(s).split("〜")[0] + "〜" + lvName(x).split("〜")[1]); s = a[i + 1]; } }); return out.join("・"); }
  const out = []; let s = a[0], p = a[0];
  for (const x of [...a.slice(1), null]) { if (x === p + 1) { p = x; continue; } out.push(s === p ? `${s}` : p === s + 1 ? `${s}・${p}` : `${s}〜${p}`); s = p = x; }
  return "レベル" + out.join("・");
}
// 範囲のレベル：全部チェック・全部外す
for (const [id, on] of [["r-lv-all", true], ["r-lv-none", false]]) $(id).onclick = () => {
  for (const c of $("r-levels").querySelectorAll("input")) c.checked = on;
  $("r-levels").dispatchEvent(new Event("change"));
};
// 全体の番号 g の項目のレベル
function lvOfFull(g) { const x = fullList()[g]; return x ? (x.from ? lvOf(x.from) : x.level) : 0; }
// 番号が重なるとき（例文の後ろのレベルは区切りが近い）は、1つおきにバーの上へ出す
function spreadLvLabels() {
  let last = -1e9, up = false;
  for (const b of $("lv-labels").children) {
    b.classList.remove("up");
    const r = b.getBoundingClientRect();
    if (r.left < last + 2 && !up) { b.classList.add("up"); up = true; } else { up = false; last = r.right; }
  }
}
window.addEventListener("resize", () => requestAnimationFrame(spreadLvLabels));

// ---- 音楽（BGM）：英語とは別に流す。聞いた回数などの記録には一切関係しない ----
const music = new Music(settings);
music.addEventListener("save", () => saveSettings());
music.addEventListener("error", e => { $("status").textContent = "音楽を流せませんでした：" + e.detail; });
const BGM_NAME = { off: "くり返しなし（最後で止まる）", all: "全曲くり返す", one: "1曲くり返す" };
function renderMusic() {
  const on = music.playing;
  $("bgm-play").innerHTML = on ? ICON.pause : ICON.play; $("bgm-play").setAttribute("aria-label", on ? "音楽を一時停止" : "音楽を再生");
  const r = settings.bgmRepeat || "all";
  $("bgm-repeat").innerHTML = repeatIcon(r); $("bgm-repeat").classList.toggle("on", r !== "off");
  $("bgm-repeat").setAttribute("aria-label", "くり返し：" + BGM_NAME[r]); $("bgm-repeat").title = BGM_NAME[r] + "（押すたびに切り替わる）";
  $("bgm-title").textContent = music.tracks.length ? `${music.index + 1}/${music.tracks.length} ${music.current?.name || ""}` : "曲がありません（設定 → 音楽 で追加）";
  $("bgm-open").classList.toggle("on", on);
}
music.addEventListener("change", renderMusic);
$("bgm-open").onclick = () => {
  const open = $("bgmbar").hidden; $("bgmbar").hidden = !open; $("bgm-open").setAttribute("aria-expanded", String(open));
  if (open && !music.tracks.length) music.reload();
};
$("bgm-play").onclick = async () => { if (!(await music.toggle())) openSettings("music"); };
$("bgm-prev").onclick = () => music.go(-1);
$("bgm-next").onclick = () => music.go(1);
$("bgm-repeat").onclick = () => { settings.bgmRepeat = { off: "all", all: "one", one: "off" }[settings.bgmRepeat || "all"]; saveSettings(); renderMusic(); };
// 設定 → 音楽
function renderMusicSettings() {
  $("m-vol").value = settings.bgmVol; $("m-vol-out").textContent = settings.bgmVol + "%";
  $("m-list").innerHTML = music.tracks.map((t, i) => `<li${i === music.index ? ' class="now"' : ""}><span>${esc(t.name)}</span><span class="hint">${(t.size / 1048576).toFixed(1)}MB</span><button type="button" class="btn small" data-m-del="${t.id}">消す</button></li>`).join("");
  $("m-clear").hidden = !music.tracks.length;
}
$("settings-dialog").addEventListener("tab", e => { if (e.detail === "music") music.reload().then(renderMusicSettings); });
music.addEventListener("change", () => { if ($("settings-dialog").open && $("settings-dialog").dataset.tab === "music") renderMusicSettings(); });
$("m-vol").oninput = e => { settings.bgmVol = +e.target.value; $("m-vol-out").textContent = settings.bgmVol + "%"; music.applyVolume(); saveSettings(); };
$("m-files").onchange = async e => {
  const files = [...e.target.files]; e.target.value = "";
  if (!files.length) return;
  $("m-status").textContent = `${files.length} 曲を保存しています…`;
  try { const n = await addTracks(files); await music.reload(); $("m-status").textContent = `${n} 曲を追加しました（同じ曲は入れ直していません）。`; }
  catch (err) { $("m-status").textContent = "保存できませんでした：" + err.message; }
  renderMusicSettings();
};
$("m-list").addEventListener("click", async e => {
  const b = e.target.closest("[data-m-del]"); if (!b) return;
  const cur = music.current?.id === b.dataset.mDel;
  if (cur) music.stop();
  await removeTrack(b.dataset.mDel); await music.reload(); renderMusicSettings();
});
$("m-clear").onclick = async () => {
  if (!confirm("保存した曲をすべて、この端末から消します。よろしいですか？")) return;
  music.stop(); await clearTracks(); await music.reload(); renderMusicSettings();
};
music.reload();

// ---- データ：フォルダを選ぶ欄（A の ① と B で同じ形）。dist と Sounds を別々に選ぶ ----
//   フォルダを選べる端末（PC）は「フォルダを選ぶ」。iPhone・iPad は「ファイルを追加」を何回か押して足していく
const canPickDir = "webkitdirectory" in document.createElement("input") && !/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SLOT = {
  dist: { label: "dist フォルダ", accept: ".json,.m4a,application/json,audio/mp4,audio/x-m4a", keep: /\.(json|m4a)$/i,
    sum: fs => { const { data: d, ja } = classifyFiles(fs); return `data.json ${d ? "あり" : "なし"}・日本語の音声 ${ja.size} 件`; } },
  sounds: { label: "Sounds フォルダ", accept: ".mp3,audio/mpeg", keep: /\.mp3$/i, sum: fs => `英語の音声 ${classifyFiles(fs).en.size} 件` },
};
if (isQuiz) SLOT.dist = { label: `問題データ（${quiz.file}）`, file: true, accept: ".json,application/json", keep: /\.json$/i, sum: fs => classifyFiles(fs).data ? "問題データ あり" : `${quiz.file} ではありません` };
const picked = { "a-dist": [], "a-sounds": [], "b-dist": [], "b-sounds": [] };
function renderSlot(el) {
  const s = SLOT[el.dataset.slot.slice(2)], fs = picked[el.dataset.slot];
  el.querySelector(".pick-state").textContent = fs.length ? s.sum(fs) : "まだ選んでいません";
  el.querySelector(".pick-reset").hidden = !fs.length;
  $("d-l-import").disabled = busy || !classifyFiles(picked["b-dist"]).data || (!isQuiz && !picked["b-sounds"].length); // でる1000問は問題データだけの入れ替えもできる
  $("d-upload").disabled = busy || !classifyFiles(picked["a-dist"]).data || !picked["a-sounds"].length;
}
for (const el of document.querySelectorAll(".pick-slot")) {
  const s = SLOT[el.dataset.slot.slice(2)];
  const dir = !s.file && (canPickDir || el.dataset.slot.startsWith("a-")); // A の ① は PC だけで出る
  el.innerHTML = `<span class="pick-name">${s.label}</span>
    <label class="btn small file-btn">${s.file ? "ファイルを選ぶ" : dir ? "フォルダを選ぶ" : "ファイルを追加"}<input type="file" ${s.file ? "" : "multiple"} hidden ${dir ? "webkitdirectory" : `accept="${s.accept}"`}></label>
    <button type="button" class="btn small pick-reset" hidden>選び直す</button>
    <span class="pick-state hint"></span>`;
  el.querySelector("input").onchange = e => {
    const fs = picked[el.dataset.slot];
    if (dir || s.file) fs.length = 0; // フォルダは選び直し。ファイルは足していく
    const seen = new Set(fs.map(f => f.name + "/" + f.size));
    for (const f of e.target.files) if (s.keep.test(f.name) && !seen.has(f.name + "/" + f.size)) fs.push(f);
    e.target.value = ""; renderSlot(el);
  };
  el.querySelector(".pick-reset").onclick = () => { picked[el.dataset.slot].length = 0; renderSlot(el); };
  renderSlot(el);
}
$("d-l-ios").hidden = canPickDir;
$("d-l-import").onclick = async () => {
  if (busy) return;
  busy = true; $("d-l-import").disabled = true;
  for (const id of ["d-download", "d-upload", "d-clear", "d-check"]) $(id).disabled = true;
  progressHere(); const bar = $("d-progress"); bar.hidden = false; bar.value = 0;
  const progress = (text, ratio) => { $("d-status").textContent = text; if (ratio != null) bar.value = ratio; };
  try {
    player.stop();
    const v = $("d-levels").value;
    const levels = v ? (([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))(v.split("-").map(Number)) : null;
    const msg = await importFromFiles([...picked["b-dist"], ...picked["b-sounds"]], progress, levels);
    const r = await (await caches.open(STORE)).match(dataKey);
    data = setData(await r.json());
    setupFilters(); reload();
    progress(msg, 1);
  } catch (e) { $("d-status").textContent = e.message; }
  finally {
    busy = false; bar.hidden = true;
    $("d-clear").disabled = false; renderRemote();
    for (const el of document.querySelectorAll(".pick-slot")) renderSlot(el); renderDevice();
  }
};
// 設定 → 音楽 → 表示：♪ ボタンを出すか（消すと操作の段もしまい、音楽を止める）
function applyBgmButton() {
  const show = settings.bgmButton !== false;
  $("bgm-open").hidden = !show; $("m-show").checked = show;
  if (!show) { $("bgmbar").hidden = true; $("bgm-open").setAttribute("aria-expanded", "false"); if (music.playing) music.pause(); }
}
$("m-show").onchange = e => { settings.bgmButton = e.target.checked; saveSettings(); applyBgmButton(); };
applyBgmButton();
// ② Google Drive から取り込む：Drive にデータがあると分かってから押せる（PC から保存したとき・確かめたときに覚える）
function renderRemote() {
  const r = remoteInfo();
  $("d-remote").textContent = !r ? "Google Drive にデータがあるか、まだ確かめていません。" : r.has ? `Google Drive にデータがあります（${r.checked} に確認）。` : `Google Drive にデータがありません（${r.checked} に確認）。先に ① で PC から保存してください。`;
  $("d-download").disabled = busy || !r?.has;
  $("d-check").disabled = busy;
}
$("d-check").onclick = () => runDrive(async token => (await checkRemote(token)) ? "Google Drive にデータがあります。取り込めます。" : "Google Drive にデータがありません。先に ① で PC から保存してください。");
renderRemote();
// 進み具合（バーと文）は、押したボタンのすぐ下に出す（上の欄に出しても見えないため）
let dataBtn = null;
$("settings-dialog").addEventListener("click", e => { const b = e.target.closest("[data-panel=data] button"); if (b) dataBtn = b; }, true);
function progressHere() {
  const row = dataBtn?.closest(".row"); if (!row) return;
  row.after($("d-progress"), $("d-status"));
  requestAnimationFrame(() => $("d-status").scrollIntoView({ block: "nearest", behavior: "smooth" }));
}
// 文が変わったら（終わったときの長い文も）見える所までスクロール
new MutationObserver(() => { if ($("settings-dialog").open) $("d-status").scrollIntoView({ block: "nearest" }); }).observe($("d-status"), { childList: true, characterData: true, subtree: true });
