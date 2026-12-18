// 英語リスニングの鬼100則の画面。本の中身（説明・例文・練習・答え）は、取り込んだデータ（oni.json の listening）から読む。
// 本の音声（ltrack-001.mp3 など）は、原本の画像と同じく鬼シリーズのデータとして取り込んだものを鳴らす
import { loadSet, pageBlob } from "./data.js";
import { setupOriginal } from "./original.js";
import { setupShell, setSummary, markTab } from "./shell.js";
import { actButtons, hush } from "./speech.js";
import { showPhrase } from "./phrases.js";

const data = (await loadSet("oni"))?.listening;
const { lessons = [], chapters = [], about = { name: "英語リスニングの鬼100則" } } = data || {};
const KEY = "listening-lab-v1"; // read: { 項目番号: 読み終えた日 } / dict: { "項目-練習-問題": { ok, misses, day } }（書き取り）
const openOriginal = setupOriginal();
const view = document.getElementById("view");

let state = { read: {}, dict: {} };
const load = () => { try { state = { read: {}, dict: {}, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* 壊れた記録は読まない */ } };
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
const SECTION = { PL: "Practice Listening", PP: "Pronunciation Practice", ANS: "ANSWER", LP: "Listening Point", TIP: "Pronunciation Tips" };
let here = null; // 「記憶」したときの場所

// ---------- 本の音声 ----------
// 下に出る再生の帯。1つの音声を鳴らし、止める・少し戻す・速さを変えられる
const audio = new Audio();
const player = h("section", { class: "player", hidden: true, "aria-label": "本の音声" });
const pTitle = h("strong"), pToggle = button("⏸", () => audio.paused ? audio.play() : audio.pause()), pTime = h("span", { class: "sub" });
const pRate = h("select", { "aria-label": "速さ" }, ...[0.75, 0.9, 1, 1.1, 1.25].map(r => new Option(r + "倍", r, r === 1, r === 1)));
player.append(pTitle, pToggle, button("‹ 5秒", () => { audio.currentTime = Math.max(0, audio.currentTime - 5); }), pRate, pTime, button("閉じる", () => stopAudio()));
document.body.append(player);
let nowTrack = 0, nowUrl = "";
const clock = s => Number.isFinite(s) ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") : "-:--";
const showTime = () => { pTime.textContent = clock(audio.currentTime) + " / " + clock(audio.duration); };
pRate.onchange = () => { audio.playbackRate = Number(pRate.value); };
audio.addEventListener("timeupdate", showTime);
audio.addEventListener("loadedmetadata", showTime);
audio.addEventListener("play", () => { pToggle.textContent = "⏸"; pToggle.setAttribute("aria-label", "止める"); markPlaying(); });
audio.addEventListener("pause", () => { pToggle.textContent = "▶"; pToggle.setAttribute("aria-label", "鳴らす"); markPlaying(); });
audio.addEventListener("ended", markPlaying);
function markPlaying() {
  for (const b of document.querySelectorAll("button.track")) b.classList.toggle("on", Number(b.dataset.track) === nowTrack && !audio.paused);
}
function stopAudio() {
  audio.pause(); player.hidden = true; document.body.classList.remove("has-player");
  if (nowUrl) URL.revokeObjectURL(nowUrl);
  nowUrl = ""; nowTrack = 0; markPlaying();
}
async function playTrack(n) {
  if (n === nowTrack && nowUrl) { if (audio.paused) audio.play(); else audio.pause(); return; }
  hush();
  const blob = await pageBlob("oni", "ltrack", n);
  if (!blob) { alert("この音声（" + n + "）は、まだこの端末にありません。設定 →「データ」で、鬼シリーズの「リスニングの鬼」を取り込んでください。"); return; }
  if (nowUrl) URL.revokeObjectURL(nowUrl);
  nowUrl = URL.createObjectURL(blob.type === "audio/mpeg" ? blob : new Blob([blob], { type: "audio/mpeg" }));
  nowTrack = n; audio.src = nowUrl; audio.playbackRate = Number(pRate.value);
  pTitle.textContent = "音声 " + n + (trackPlace.get(n) ? "（" + trackPlace.get(n) + "）" : "");
  player.hidden = false; document.body.classList.add("has-player");
  try { await audio.play(); } catch { markPlaying(); }
}
const trackButton = (n, label = "音声 " + n) => h("button", { type: "button", class: "track", "data-track": n, onclick: () => playTrack(n) }, "▶ " + label);

// 音声ごとの場所（音声の一覧と、再生の帯に出す）。1つの音声が何か所にも出るときは、最初の場所
const trackPlace = new Map(), trackList = [];
for (const l of lessons) {
  let sec = null;
  for (const b of l.blocks) {
    if (b.k === "sec") sec = b;
    const n = b.k === "audio" ? b.n : b.k === "sec" ? b.track : null;
    if (!n || trackPlace.has(n)) continue;
    const where = b.k === "audio" ? "本文" + (sec ? "（" + SECTION[sec.kind] + "）" : "") : SECTION[b.kind] + " (" + b.no + ")";
    trackPlace.set(n, "Must " + two(l.no) + " " + where);
    trackList.push({ n, l, where });
  }
}
trackList.sort((a, b) => a.n - b.n);

// ---------- 書き取り ----------
const norm = s => (s || "").toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9'℃]+/g, " ").trim();
const dictKey = (no, sec, n) => no + "-" + sec + "-" + n;
// 練習の問題のうち、英文が空のもの（書き取り）と、その答え（同じ番号の ANSWER の問題）
function dictations(l) {
  const out = [], answers = new Map();
  let sec = null;
  for (const b of l.blocks) {
    if (b.k === "sec") { sec = b; continue; }
    if (b.k !== "q" || !sec) continue;
    if (sec.kind === "ANS" && b.en) answers.set(sec.no + "-" + b.n, b);
    if (sec.kind === "PL" && !b.en) out.push({ l, sec: sec.no, q: b });
  }
  return out.map(x => ({ ...x, a: answers.get(x.sec + "-" + x.q.n) })).filter(x => x.a);
}
function renderDictation(x) {
  const key = dictKey(x.l.no, x.sec, x.q.n), record = () => state.dict[key];
  const status = () => { const r = record(); return r ? h("span", { class: "sub" }, r.ok ? "　前回：○" : "　前回：×（" + r.misses + "回）") : ""; };
  const head = h("span", {}, h("b", {}, "(" + x.q.n + ")"), status());
  const input = h("input", { type: "text", lang: "en", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "(" + x.q.n + ") に聞こえた英語" });
  const result = h("div");
  const answer = () => h("p", { class: "answer" }, english(x.a.en), x.a.ja ? h("span", { class: "ja" }, "　" + x.a.ja) : "");
  const mark = ok => { const was = record(); state.dict[key] = { ok, misses: (was?.misses || 0) + (ok ? 0 : 1), day: today() }; save(); head.replaceChildren(h("b", {}, "(" + x.q.n + ")"), status()); };
  const check = () => {
    if (!input.value.trim()) return input.focus();
    const ok = norm(input.value) === norm(x.a.en);
    mark(ok);
    result.replaceChildren(h("div", { class: "msg " + (ok ? "good" : "bad") }, ok ? "正解です。" : "違います。もう一度聞くか、答えを見てください。"), ok ? answer() : "");
  };
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) check(); });
  const show = () => { if (!record()?.ok || record().day !== today()) mark(false); result.replaceChildren(answer()); };
  return h("div", { class: "item dict" }, h("div", { class: "row" }, head, input), h("div", { class: "row" }, button("答え合わせ", check, true), button("答えを見る", show)), result);
}

// ---------- 項目 ----------
function renderBlocks(lesson) {
  const out = [], dicts = new Map(dictations(lesson).map(x => [x.sec + "-" + x.q.n, x]));
  let box = out, list = null, sec = null; // box: いま足している所（答えは開け閉めできる枠の中）
  const add = el => box.push ? box.push(el) : box.append(el);
  lesson.blocks.forEach(b => {
    if (b.k !== "ex") list = null;
    if (b.k === "sec") {
      sec = b;
      const title = h("h3", { class: "sec " + b.kind.toLowerCase() }, SECTION[b.kind] + (b.no ? " (" + b.no + ")" : ""), b.track ? trackButton(b.track) : "");
      if (b.kind === "ANS") { const d = h("details", { class: "answer-box" }, h("summary", {}, "答えと解説（ANSWER " + b.no + "）を見る")); out.push(d); box = d; add(title); return; }
      if (b.kind !== "LP") box = out; // Listening Point は答えの解説なので、答えの枠の中に入れる
      add(title); return;
    }
    if (b.k === "audio") { add(h("p", { class: "track-line" }, trackButton(b.n))); return; }
    if (b.k === "ex") {
      if (!list) { list = h("ul", { class: "ex" }); add(list); }
      list.append(h("li", {}, h("span", {}, english(b.en)), b.ja ? h("span", { class: "ja" }, b.ja) : "", acts(b.en, b.ja || "")));
      return;
    }
    if (b.k === "q") {
      const d = sec?.kind === "PL" && !b.en && dicts.get(sec.no + "-" + b.n);
      if (d) { add(renderDictation(d)); return; }
      if (!b.en) { add(h("p", { class: "q" }, h("b", {}, "(" + b.n + ")　"), h("span", { class: "sub" }, "（書き取り）"))); return; }
      add(h("p", { class: "q" }, h("b", {}, "(" + b.n + ")　"), english(b.en), b.opt ? h("span", { class: "opt" }, "（" + b.opt + "）") : "",
        b.ja ? h("span", { class: "ja" }, b.ja) : "", sec?.kind === "PP" ? acts(b.en, b.ja || "") : ""));
      return;
    }
    if (b.k === "h") add(h("h3", { class: "topic" }, b.t));
    else add(h("p", {}, b.t));
  });
  return out;
}

function showLesson(no) {
  const k = lessons.findIndex(l => l.no === no);
  if (k < 0) return showHome();
  const lesson = lessons[k], prev = lessons[k - 1], next = lessons[k + 1];
  here = { href: "#/" + no, label: mustName(lesson) };
  document.title = lesson.title + "｜" + about.name;
  const finish = () => { state.read[no] = today(); save(); location.hash = next ? "#/" + next.no : "#/"; };
  view.replaceChildren(
    h("p", { class: "sub" }, "Must " + two(no) + "　", h("button", { type: "button", class: "link", onclick: () => openOriginal("listening", lesson.page) }, "原本を開く（p." + lesson.page + "–" + lesson.end + "）")),
    h("h1", {}, lesson.title), lesson.sub ? h("p", { class: "lead" }, lesson.sub) : "",
    h("article", { class: "paper listening" }, renderBlocks(lesson)),
    h("div", { class: "readBox" }, h("span", {}, state.read[no] ? "読み終えた日：" + state.read[no] : "読み終えたら印を付けます。"), button(next ? "読み終えた（次の項目へ）" : "読み終えた", finish, true)),
    h("div", { class: "foot" }, prev ? h("a", { href: "#/" + prev.no }, "‹ " + mustName(prev)) : h("span"), next ? h("a", { href: "#/" + next.no }, mustName(next) + " ›") : h("span")));
}

// ---------- 目次 ----------
const dictDone = l => dictations(l).filter(x => state.dict[dictKey(l.no, x.sec, x.q.n)]?.ok).length;
function showHome() {
  document.title = about.name;
  const misses = missed();
  const row = l => { const d = dictations(l).length; return h("li", {}, h("div", {}, h("a", { class: "title", href: "#/" + l.no }, (state.read[l.no] ? "✓ " : "") + mustName(l)),
    h("div", { class: "sub" }, [l.sub, d ? "書き取り " + dictDone(l) + " / " + d : ""].filter(Boolean).join("　")))); };
  const read = Object.keys(state.read).length;
  view.replaceChildren(h("h1", {}, about.name),
    h("p", {}, "本の説明と練習を、本の音声で聞きながら読めます。「▶ 音声」を押すと下に再生の帯が出て、止める・戻す・速さを変えることができます。書き取りの問題は、聞こえた英語を入れて答え合わせができます。"),
    misses.length ? h("div", { class: "due" }, h("p", {}, h("strong", {}, "間違えた書き取りが" + misses.length + "問あります")), h("p", {}, h("a", { class: "btn primary", href: "#/review" }, "やり直す"))) : "",
    ...chapters.map(({ name, from, to }) => {
      const group = lessons.filter(l => l.no >= from && l.no <= to), done = group.filter(l => state.read[l.no]).length;
      return h("details", { class: "chapter", open: (done > 0 && done < group.length) || (!read && from === 1) },
        h("summary", {}, h("strong", {}, name), h("span", { class: "sub" }, "　" + done + " / " + group.length + " 項目")), h("ul", { class: "list" }, group.map(row)));
    }),
    h("p", { class: "sub", style: "margin-top:36px" }, "記録はこの端末に保存され、「同期する」でほかの端末と共有できます。本文は原本の文字を読み取ったものです。おかしなところは「原本を開く」で確かめてください。"));
}

// ---------- 音声の一覧 ----------
function showTracks() {
  document.title = "音声の一覧｜" + about.name;
  here = { href: "#/tracks", label: "音声の一覧" };
  view.replaceChildren(h("h1", {}, "音声の一覧"), h("p", {}, "本の音声 " + trackList.length + " 個です。押すと鳴り、項目の名前を押すとその項目を開きます。"),
    h("ul", { class: "list tracks" }, trackList.map(x => h("li", {}, trackButton(x.n), h("div", {}, h("a", { href: "#/" + x.l.no }, mustName(x.l)), h("div", { class: "sub" }, x.where))))));
}

// ---------- 間違えた書き取り ----------
const missed = () => lessons.flatMap(dictations).filter(x => state.dict[dictKey(x.l.no, x.sec, x.q.n)]?.ok === false);
function showMissed() {
  document.title = "間違えた書き取り｜" + about.name;
  const list = missed();
  here = { href: "#/review", label: "間違えた書き取り" };
  const trackOf = x => x.l.blocks.find(b => b.k === "sec" && b.kind === "PL" && b.no === x.sec)?.track;
  view.replaceChildren(h("h1", {}, "間違えた書き取り"),
    list.length ? h("p", {}, "正解すると、この一覧から消えます。") : h("p", {}, "いま間違えたままの書き取りはありません。"),
    ...list.map(x => h("div", {}, h("p", { class: "sub", style: "margin:22px 0 0" }, h("a", { href: "#/" + x.l.no }, mustName(x.l)), "　Practice Listening (" + x.sec + ")　", trackOf(x) ? trackButton(trackOf(x)) : ""), renderDictation(x))));
}

function route() {
  hush();
  const [, a, b] = location.hash.split("/");
  markTab(a === "tracks" ? 1 : a === "review" ? 2 : 0);
  setSummary(a === "tracks" ? "音声の一覧" : a === "review" ? "間違えた書き取り" : Number(a) ? "Must " + two(a) : `${lessons.length}項目のうち${Object.keys(state.read).length}項目を読んだ`);
  here = null;
  if (a === "tracks") showTracks();
  else if (a === "review") showMissed();
  else if (Number(a)) showLesson(Number(a));
  else showHome();
  markPlaying();
  if (showPhrase(b)) return;
  scrollTo(0, 0);
}
setupShell({ tabs: [["目次", "#/"], ["音声", "#/tracks"], ["間違えた書き取り", "#/review"]], ready: !!data, place: () => here });
if (data) {
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) { load(); if (!/^#\/\d/.test(location.hash)) route(); } });
  addEventListener("books-synced", () => { load(); if (!/^#\/\d/.test(location.hash)) route(); });
  addEventListener("hashchange", () => { route(); view.focus({ preventScroll: true }); });
  route();
}
