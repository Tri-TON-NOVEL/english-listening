// 学習の記録（この端末の localStorage に保存）
//   k: 「覚えた」チェック / c: テストの正解数 / x: 不正解数 / r: 前回の結果（1=正解, 0=不正解） / t: 前回テストした時刻
"use strict";

const KEY = "uew-progress-v1";
let P = {};
try { P = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
const save = () => localStorage.setItem(KEY, JSON.stringify(P));

export const keyOf = item => item.kind === "sentence" ? "s" + item.s.id : "w" + item.w.no;
export const getRec = k => P[k] || null;
export const isKnown = k => !!P[k]?.k;

export function setKnown(k, on) {
  const r = P[k] ||= {};
  if (on) r.k = 1; else delete r.k;
  if (!Object.keys(r).length) delete P[k];
  save();
}

export function record(k, ok) {
  const r = P[k] ||= {};
  if (ok) r.c = (r.c || 0) + 1; else r.x = (r.x || 0) + 1;
  r.r = ok ? 1 : 0; r.t = Date.now();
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
    default: return true;
  }
}
