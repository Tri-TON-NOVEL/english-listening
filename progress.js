// 学習の記録（この端末の localStorage に保存し、Google Drive の記録と同期する）
//   k: 「覚えた」チェック / c: テストの正解数 / x: 不正解数 / r: 前回の結果（1=正解, 0=不正解） / t: 前回テストした時刻
//   u: この項目を最後に変えた時刻（同期で、新しい方を残すのに使う）
"use strict";

const KEY = "uew-progress-v1";
let P = {};
try { P = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
const listeners = new Set();
const save = () => { localStorage.setItem(KEY, JSON.stringify(P)); for (const f of listeners) f(); };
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

export function record(k, ok) {
  const r = P[k] ||= {};
  if (ok) r.c = (r.c || 0) + 1; else r.x = (r.x || 0) + 1;
  r.r = ok ? 1 : 0; r.t = r.u = Date.now();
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

// ---- 同期 ----
// 2つの記録をまとめる：項目ごとに、最後に変えた時刻（u）が新しい方を残す
export function mergeProgress(a, b) {
  const out = { ...a };
  for (const [k, r] of Object.entries(b || {})) if (!out[k] || (r.u || 0) > (out[k].u || 0)) out[k] = r;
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
