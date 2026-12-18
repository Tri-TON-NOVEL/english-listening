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
// 読む本・解く本（教科書と鬼シリーズ）。取り込みの単位は「まとまり（set）」。鬼シリーズは原本を互いに参照するので、1つのまとまりにする
//   need: 取り込むデータに必ず入っている本（英熟語は後から足したので、入っていない古いデータも受け付ける）
//   file: 文章のデータ / parts: 原本の画像（名前は「id-ページ3桁.jpg」。フォルダの名前が分からない iPhone でも、ファイル名だけで見分けられる）
//     ext: "mp3" の組は本の音声（「id-番号3桁.mp3」）。画像と同じように取り込み・Drive に保存する
export const SETS = {
  forest: { name: "総合英語Forest 6th", books: ["forest"], file: "forest.json", folder: "forest", store: "forest-book-v1", base: "./_forest/", drive: "f6k-",
    parts: [{ id: "forest", name: "総合英語Forest 6th", first: 17, last: 640, label: "p." }] },
  oni: { name: "鬼シリーズ", books: ["grammar", "writing", "idioms", "listening", "oniq"], need: ["grammar", "writing"], file: "oni.json", folder: "oni", store: "oni-book-v1", base: "./_oni/", drive: "o1k-",
    parts: [{ id: "grammar", name: "英文法の鬼100則", first: 1, last: 440, label: "PDF " }, { id: "idioms", name: "英熟語の鬼100則", first: 1, last: 438, label: "PDF " },
      { id: "listening", name: "英語リスニングの鬼100則", first: 1, last: 438, label: "PDF " }, { id: "writing", name: "英語ライティングの鬼100則", first: 1, last: 446, label: "PDF " },
      { id: "ltrack", name: "英語リスニングの鬼100則の音声", first: 1, last: 228, label: "音声 ", ext: "mp3" },
      { id: "oniq", name: "英文法の鬼1000問", first: 1, last: 639, label: "p." }] }, // 組は後ろに足していく（前の組の番号を変えないため）
  taizen: { name: "真・英文法大全", books: ["taizen"], file: "taizen.json", folder: "taizen", store: "taizen-book-v1", base: "./_taizen/", drive: "t1k-", // 画像の番号は PDF のページ。印刷されたページとの対応は taizen.json の printed
    parts: [{ id: "taizen", name: "真・英文法大全", first: 1, last: 904, label: "PDF " }] }
};
const extOf = id => Object.values(SETS).flatMap(s => s.parts).find(p => p.id === id)?.ext || "jpg";
export const pageFile = (id, n) => `${id}-${String(n).padStart(3, "0")}.${extOf(id)}`;

// 左上のリストに出す本。page: その本の画面。set: データのまとまり。本を増やすときは、ここに足す
export const BOOKS = {
  uew: { name: "究極の英単語", page: "index.html", set: "uew" },
  deru: { name: "でる1000問", page: "index.html", set: "deru" },
  goi: { name: "語彙・熟語1000問", page: "index.html", set: "goi" },
  forest: { name: "総合英語Forest 6th", page: "forest.html", set: "forest" },
  taizen: { name: "真・英文法大全", page: "taizen.html", set: "taizen" },
  grammar: { name: "英文法の鬼100則", page: "grammar.html", set: "oni" },
  idioms: { name: "英熟語の鬼100則", page: "idioms.html", set: "oni" },
  listening: { name: "英語リスニングの鬼100則", page: "listening.html", set: "oni" },
  writing: { name: "英語ライティングの鬼100則", page: "writing.html", set: "oni" },
  oniq: { name: "英文法の鬼1000問", page: "oniq.html", set: "oni" }
};
const picked = document.documentElement.dataset.book;
export const BOOK = BOOKS[picked] ? picked : "uew";
export const SET = BOOKS[BOOK].set;
export const material = SETS[SET] || null;   // 教科書・鬼シリーズのとき
export const quiz = QUIZ[BOOK] || null;
export const QUIZ_BOOKS = QUIZ;
export const isQuiz = !!quiz;
export const BOOK_NAME = BOOKS[BOOK].name;
// 「取り込むデータ」の名前（まとまりごと）
export const DATASETS = { uew: "究極の英単語", deru: "でる1000問", goi: "語彙・熟語1000問", forest: "総合英語Forest 6th", taizen: "真・英文法大全", oni: "鬼シリーズ（英文法・ライティング・英熟語・リスニング・1000問）" };
export const DATASET_NAME = DATASETS[SET];
// 選んだファイルの名前から、どの本のデータかを見分ける（違う本のものを選んだときに知らせる）
export function guessSet(files) {
  const has = re => files.some(f => re.test(f.name));
  for (const [id, s] of Object.entries(SETS)) if (has(new RegExp("^" + s.file.replace(".", "\\.") + "$", "i")) || has(new RegExp(`^(${s.parts.map(p => p.id).join("|")})-\\d{3}\\.(jpg|mp3)$`, "i"))) return id;
  if (has(/^goi-?questions.*\.json$|^Goi1000_\d{4}\.mp3$/i)) return "goi";
  if (has(/^questions.*\.json$|^Deru1000_\d{4}\.mp3$/i)) return "deru";
  if (has(/^data\.json$/i)) return "uew";
  return null;
}

// ---- 原本の画像のまとめ方（取り込み・Drive への保存は、50ページずつを1組にする） ----
const PER = 50;
export const pageLevel = file => { // 画像の名前 → 組の番号（この本の画像でなければ null）
  const m = /^([a-z]+)-(\d{3})\.(jpg|mp3)$/.exec(file), i = m ? material.parts.findIndex(p => p.id === m[1] && (p.ext || "jpg") === m[3]) : -1;
  if (i < 0 || +m[2] < material.parts[i].first || +m[2] > material.parts[i].last) return null;
  return (i + 1) * 100 + Math.ceil(m[2] / PER);
};
export const partOfLevel = lv => material.parts[Math.floor(lv / 100) - 1];
export const pagesOfPart = p => Array.from({ length: p.last - p.first + 1 }, (_, i) => pageFile(p.id, p.first + i));
export const levelsOfPart = p => [...new Set(pagesOfPart(p).map(pageLevel))];
export const pageLevelName = lv => { const p = partOfLevel(lv), k = lv % 100; return `${p.name} ${Math.max(p.first, (k - 1) * PER + 1)}〜${Math.min(p.last, k * PER)}${p.ext ? "番" : "ページ"}`; };
// 保存した形を確かめる（形の違うデータで上書きしない）
export function readMaterial(json) {
  const bad = () => new Error(`${material.file} の中身が「${DATASET_NAME}」のものではありません。選び直してください。`);
  if (!json || json.set !== SET) throw bad();
  if (SET === "forest" ? !json.chapters?.length : SET === "taizen" ? !json.parts?.length || !json.printed?.length : !(material.need || material.books).every(b => json[b]?.lessons?.length)) throw bad();
  return json;
}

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

// 別の本の画面から問題を見るときの形（音声などは付けない）。key は学習の記録のキー
export const quizList = json => (Array.isArray(json) ? json : json?.questions || []).filter(q => Number.isInteger(q.bookNo) && BLANK.test(q.stem || "") && q.choices?.[q.answer])
  .map(q => ({ no: q.bookNo, id: pad(q.bookNo), key: "s" + pad(q.bookNo), en: q.stem.replace(BLANK, () => q.choices[q.answer]), quiz: { ...q, parts: q.stem.split(BLANK) } }));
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
