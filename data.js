// 単語・例文データと音声の入手先
// 本番: Google Drive から取り込んで端末の Cache Storage に保存したもの（drive.js が保存する）
// 開発: 端末に無ければ開発用サーバー（tools/serve.ps1）の dist/ と Sounds/ から読む
"use strict";

import { quiz, isQuiz, quizData, quizList, QUIZ_BOOKS, material, SETS, pageFile } from "./book.js";

const isDev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname); // 開発用サーバーのときだけ dist/ Sounds/ books-data/ を見る
const keyBase = path => new URL(isDev ? path.replace("./", "../app/") : path, location.href).href; // 開発用サーバーでは、app/ で取り込んだデータも使えるように同じキーにする
export const STORE = material ? material.store : quiz ? quiz.store : "uew-book-v1"; // 書籍データを置く Cache Storage の名前（本ごとに分ける）
const base = keyBase(material ? material.base : quiz ? quiz.base : "./_book/"); // 保存用のキー（実在しない URL）
export const dataKey = base + "data.json";
export const audioKey = (file, kind) => base + kind + "/" + encodeURIComponent(file);

let data = null;

// ---- 教科書・鬼シリーズ：文章と原本の画像 ----
const fromDevice = async (set, path) => { try { return await (await caches.open(SETS[set].store)).match(keyBase(SETS[set].base) + path) || null; } catch { return null; } };
const fromServer = async (set, file) => { // 開発用サーバーのときだけ
  if (!isDev) return null;
  try { const r = await fetch(`../books-data/${SETS[set].folder}/${file}`, { cache: "no-store" }); return r.ok && !/html/.test(r.headers.get("content-type") || "") ? r : null; } catch { return null; }
};
// まとまりの文章（無ければ null）。別の本からも読む（問題集から教科書の節へのリンクなど）
export async function loadSet(set) {
  for (const r of [await fromDevice(set, "data.json"), await fromServer(set, SETS[set].file)]) if (r) try { return await r.json(); } catch {}
  return null;
}
// 問題集（deru・goi）の問題を、別の本の画面から読む。取り込んでいなければ null
export async function loadQuizBook(book) {
  const q = QUIZ_BOOKS[book];
  try { const r = await (await caches.open(q.store)).match(keyBase(q.base) + "data.json"); if (r) return quizList(await r.json()); } catch {}
  if (isDev) try { const r = await fetch(`../${book}/${q.file}`, { cache: "no-store" }); if (r.ok && /json/.test(r.headers.get("content-type") || "")) return quizList(await r.json()); } catch {} // 開発用サーバーのときだけ
  return null;
}
// 原本の1ページ（無ければ null）
export async function pageBlob(set, id, n) {
  const file = pageFile(id, n), r = await fromDevice(set, "page/" + file) || await fromServer(set, file);
  return r ? r.blob() : null;
}

export function setData(d) {
  data = d.questions ? quizData(d) : d;
  data.wordByNo = new Map(data.words.map(w => [w.no, w]));
  data.sentenceById = new Map(data.sentences.map(s => [s.id, s]));
  data.categories = [...new Set(data.sentences.map(s => s.category).filter(Boolean))];
  return data;
}

// 端末に保存したデータ → 開発用サーバー の順に探す。どちらも無ければ null
export async function loadData() {
  if (data) return data;
  try {
    const r = await (await caches.open(STORE)).match(dataKey);
    if (r) return setData(await r.json());
  } catch {}
  if (!isDev || isQuiz) return null;
  try {
    const r = await fetch("../dist/data.json", { cache: "no-store" });
    if (r.ok && /json/.test(r.headers.get("content-type") || "")) { const d = setData(await r.json()); d.dev = true; return d; }
  } catch {}
  return null;
}

export const getData = () => data;

// 音声ファイルの中身（kind: "en" = 本の英語音声 / "ja" = 事前に作った日本語音声）
export async function audioBytes(file, kind = "en") {
  try {
    const r = await (await caches.open(STORE)).match(audioKey(file, kind));
    if (r) return r.arrayBuffer();
  } catch {}
  if (!isDev || isQuiz) throw new Error("音声がこの端末にありません。設定の「データ」から取り込んでください。");
  let url;
  if (kind === "ja") url = "../dist/ja/" + encodeURIComponent(file);
  else {
    const path = data?.audioPaths?.[file];
    if (!path) throw new Error("音声がこの端末にありません。設定の「データ」から取り込んでください。");
    url = "../Sounds/" + path.split("/").map(encodeURIComponent).join("/");
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error("音声がこの端末にありません。設定の「データ」から取り込んでください。");
  return r.arrayBuffer();
}
