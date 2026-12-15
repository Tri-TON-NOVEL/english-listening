// 学習の記録（この端末の localStorage に保存し、Google Drive の記録と同期する）
//   k: 「覚えた」チェック / c: テストの正解数 / x: 不正解数 / r: 前回の結果（1=正解, 0=不正解） / t: 前回テストした時刻
//   tm: 最後にテストした出題のしかた / pt: 最後に聞いた時刻
//   u: この項目を最後に変えた時刻（同期で、新しい方を残すのに使う）
"use strict";

import { BOOK } from "./book.js";

const KEY = BOOK + "-progress-v1"; // 本ごとに分ける
let P = {};
try { P = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
const listeners = new Set();
const save = (kind = "edit") => { localStorage.setItem(KEY, JSON.stringify(P)); for (const f of listeners) f(kind); };
export const onProgressChange = f => listeners.add(f);

export const keyOf = item => item.kind === "sentence" ? "s" + item.s.id : "w" + item.w.no;
export const getRec = k => P[k] || null;
export const isKnown = k => !!P[k]?.k;

export function setKnown(k, on) {
  const r = P[k] ||= {};
  if (on) r.k = 1; else delete r.k;
  r.u = Date.now(); // チェックを外したことも同期で伝えるため、空でも残す
  save();
}

// mode: 出題のしかた（en-ja / ja-en / shadow / dict）。missed: 言えなかった・書けなかった単語
//   m: { 出題のしかた: [正解数, 不正解数] } / mc: { 単語: 間違えた回数 }
// attempt: { score, heard }（音声・入力で答えたとき）。h に直近 5 回ぶんを残す（同期するファイルが大きくなりすぎないように）：[時刻, 出題, 正解1/0, 一致%, 聞き取った・入力した文]
export function record(k, ok, mode = "", missed = [], attempt = null) {
  const r = P[k] ||= {};
  if (attempt) { (r.h ||= []).push([Date.now(), mode, ok ? 1 : 0, Math.round((attempt.score || 0) * 100), String(attempt.heard || "").slice(0, 200)]); if (r.h.length > 5) r.h.splice(0, r.h.length - 5); }
  if (ok) r.c = (r.c || 0) + 1; else r.x = (r.x || 0) + 1;
  if (mode) { const m = (r.m ||= {})[mode] ||= [0, 0]; m[ok ? 0 : 1]++; }
  if (missed.length) { r.mc ||= {}; for (const w of missed) r.mc[w] = (r.mc[w] || 0) + 1; }
  r.r = ok ? 1 : 0; r.t = r.u = Date.now(); if (mode) r.tm = mode; // 最後にテストした日時と出題のしかた
  save();
}

// 範囲の絞り込み（"" すべて / unknown 覚えていない / known 覚えた / wrong 前回× / untested まだテストしていない）
export function matchKnown(k, filter) {
  const r = P[k];
  switch (filter) {
    case "unknown": return !r?.k;
    case "known": return !!r?.k;
    case "wrong": return r?.r === 0;
    case "untested": return r?.r == null;
    case "err": return r?.e != null;
    case "weak": return (r?.x || 0) > 0 && (r.x || 0) >= (r.c || 0); // 苦手：× が ○ と同じか多い
    default: return true;
  }
}

// ---- 同期 ----
// 聞いた回数（p）だけは、端末ごとに大きい方を残す（リセットの時刻より前のものは捨てる）
export function mergeProgress(a = {}, b = {}) {
  const E = Math.max(a._?.pe || 0, b._?.pe || 0);
  const out = { _: { ...a._, ...b._, pe: E } };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === "_") continue;
    const ra = a[k], rb = b[k];
    const base = rb && (!ra || (rb.u || 0) > (ra.u || 0)) ? rb : ra;
    const r = { ...base }; delete r.p; delete r.pe; delete r.pt;
    const pe = Math.max(ra?.pe || 0, rb?.pe || 0);
    if (pe >= E) {
      const p = {};
      for (const x of [ra, rb]) if (x?.p && (x.pe || 0) === pe) for (const [d, n] of Object.entries(x.p)) p[d] = Math.max(p[d] || 0, n);
      if (Object.keys(p).length) { r.p = p; r.pt = Math.max(ra?.pt || 0, rb?.pt || 0); }
      if (pe) r.pe = pe; // 項目ごとに消した時刻も伝える（古い回数を戻さない）
    }
    if (Object.keys(r).length) out[k] = r;
  }
  return out;
}
export const allProgress = () => P;
// Drive の記録とまとめた結果を取り込む。変わった項目があれば true
// （同期している間にこの端末で変えた項目は、新しいのでそのまま残る）
export function applyMerged(merged) {
  const next = mergeProgress(merged, P);
  const changed = JSON.stringify(next) !== JSON.stringify(P);
  if (changed) { P = next; localStorage.setItem(KEY, JSON.stringify(P)); }
  return changed;
}

// ---- 聞いた回数 ----
// 端末ごとに数えて（p: { 端末ID: 回数 }）、同期では端末ごとに大きい方を残す（2台で同時に聞いても数が消えない）。
// リセットは「リセットした時刻」（P._.pe）を全端末に配り、それより前の回数は数えない
const DEV = localStorage.getItem("uew-device-id") || (() => { const id = Math.random().toString(36).slice(2, 10); localStorage.setItem("uew-device-id", id); return id; })();
const epoch = () => P._?.pe || 0;
export function addPlay(k) {
  const r = P[k] ||= {};
  if ((r.pe || 0) < epoch()) { r.p = {}; r.pe = epoch(); }
  (r.p ||= {})[DEV] = (r.p[DEV] || 0) + 1;
  r.pt = Date.now();
  save("play");
}
export function plays(k) {
  const r = P[k];
  if (!r?.p || (r.pe || 0) < epoch()) return 0;
  return Object.values(r.p).reduce((a, b) => a + b, 0);
}
export function resetPlays() {
  P._ = { ...P._, pe: Date.now() };
  for (const [k, r] of Object.entries(P)) if (k !== "_") { delete r.p; delete r.pe; }
  save("reset");
}

// ---- OCR の誤りの報告（e: メモ。空文字でも「誤りあり」） ----
export const errNote = k => P[k]?.e ?? null;
export function setErr(k, note) {
  const r = P[k] ||= {};
  if (note == null) delete r.e; else r.e = String(note);
  r.u = Date.now();
  save();
}
export const errList = () => Object.entries(P).filter(([k, r]) => k !== "_" && r.e != null).map(([k, r]) => [k, r.e]);

// ---- 選んだ記録だけを消す（項目ごと・まとめて） ----
// fields: plays 聞いた回数 / test テストの成績（○×・出題のしかた別・前回・聞き取った文・間違えた単語） / known 覚えた / err OCR の誤り
// 消したことも同期で伝わるように、u（変えた時刻）や pe（聞いた回数を数え直す時刻）を今にする
export function clearItems(keys, fields) {
  const now = Date.now();
  for (const k of keys) {
    const r = P[k]; if (!r) continue;
    if (fields.plays) { delete r.p; delete r.pt; r.pe = now; }
    if (fields.test) { for (const f of ["c", "x", "r", "t", "tm", "m", "mc", "h"]) delete r[f]; r.u = now; }
    if (fields.known) { delete r.k; r.u = now; }
    if (fields.err) { delete r.e; r.u = now; }
  }
  save();
}

// ---- テストの ○ × の取り消し（押し間違いを元に戻す）。聞いた回数はそのまま ----
export const snapshot = k => P[k] ? JSON.parse(JSON.stringify(P[k])) : null;
export function restoreRec(k, prev) {
  const cur = P[k] || {}, r = prev ? { ...prev } : {};
  for (const f of ["p", "pe", "pt"]) { if (cur[f] != null) r[f] = cur[f]; else delete r[f]; }
  r.u = Date.now(); // 取り消したことも同期で伝える
  P[k] = r;
  save();
}
