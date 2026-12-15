// いま使っている本（アプリ上部の選択で切り替える）。本ごとの違いはここにまとめる
//   uew:  究極の英単語（例文と単語。1000語ごとのレベル）
//   deru: でる1000問（4択問題。100問ごとに区切る）。1問を「例文1つ」の形に直し、学習・テストなどは同じ画面で動かす
//   goi:  語彙・熟語・コロケーション1000問（4択問題。deru と同じ形。音声は PC で作った合成音）
"use strict";

export const BOOK_KEY = "uew-book";   // 選んだ本（index.html の先頭でも読む）
// 4択の本。store・base: 端末の保存場所 / drive: Drive のファイル名の頭 / record: 学習の記録の名前の頭（drive とかぶらせない）
const QUIZ = {
  deru: { name: "でる1000問", last: 1049, audio: "Deru1000_", store: "deru-book-v1", base: "./_deru/", drive: "d1k-", record: "deru-", file: "questions.json" },
  goi: { name: "語彙・熟語1000問", last: 1000, audio: "Goi1000_", store: "goi-book-v1", base: "./_goi/", drive: "g1k-", record: "goi-", file: "goi-questions.json" }
};
const picked = document.documentElement.dataset.book;
export const BOOK = QUIZ[picked] ? picked : "uew";
export const quiz = QUIZ[BOOK] || null;
export const isQuiz = !!quiz;
export const BOOK_NAME = quiz ? quiz.name : "究極の英単語";

export const UNIT = isQuiz ? 100 : 1000;     // ひとつの区切り（レベル）に入る番号の数
export const LAST_NO = quiz ? quiz.last : 12000;
export const LEVELS = Math.ceil(LAST_NO / UNIT);
export const lvOf = no => Math.ceil(no / UNIT);
const firstOf = l => (l - 1) * UNIT + 1;
export const lvName = l => isQuiz ? `${firstOf(l)}〜${Math.min(LAST_NO, l * UNIT)}番` : `レベル${l}`;
export const lvShort = l => isQuiz ? String(firstOf(l)) : String(l);   // 位置バーの目盛り
export const LV_WORD = isQuiz ? "100問の区切り" : "レベル";

// ---- 4択の本のデータ ----
const pad = n => String(n).padStart(4, "0");
export const quizAudio = no => `${quiz.audio}${pad(no)}.mp3`;
export const quizAudioNo = file => { const m = /^([A-Za-z]+1000_)(\d{4})\.mp3$/i.exec(file); return m && m[1].toLowerCase() === quiz.audio.toLowerCase() ? +m[2] : null; }; // この本の音声の番号
const BLANK = /[-‐–—―]{3,}/;
export const AB = ["A", "B", "C", "D"];

// questions.json（問題の配列。{questions:[…]} の形でもよい）→ 保存する形。使えない問題は除く
export function readQuestions(json, built) {
  const list = Array.isArray(json) ? json : json?.questions;
  if (!Array.isArray(list)) throw new Error("問題データの形が違います。questions.json を選んでください。");
  if ((json.book || "deru") !== BOOK) throw new Error(`これは「${QUIZ[json.book || "deru"]?.name || json.book}」の問題データです。「${BOOK_NAME}」の ${quiz.file} を選んでください。`);
  const seen = new Set();
  const questions = list.filter(q => Number.isInteger(q.bookNo) && q.bookNo > 0 && !seen.has(q.bookNo) && BLANK.test(q.stem || "") &&
    AB.every(a => q.choices?.[a]) && AB.includes(q.answer) && seen.add(q.bookNo))
    .map(({ bookNo, knockNo, stem, choices, answer, translation, explanation, notes, vocab, point }) => ({ bookNo, knockNo, stem, choices, answer, translation, explanation, notes, vocab, point }))
    .sort((a, b) => a.bookNo - b.bookNo);
  if (!questions.length) throw new Error("使える問題がありません。questions.json を選んでください。");
  return { questions, built };
}

// 保存した形 → 画面で使う形（1問＝例文1つ。en は正解を入れた英文）
export function quizData({ questions, built }) {
  return {
    built, words: [],
    sentences: questions.map(q => ({
      id: pad(q.bookNo), from: q.bookNo, words: [], phrases: [], category: "",
      en: q.stem.replace(BLANK, () => q.choices[q.answer]), ja: q.translation || "",
      audio: { file: quizAudio(q.bookNo), start: 0, end: 3600 }, jaAudio: null, // 1ファイル＝1問の英文
      quiz: { ...q, parts: q.stem.split(BLANK) }
    }))
  };
}
