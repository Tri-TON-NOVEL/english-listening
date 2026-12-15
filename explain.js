// 例文の文構造の解説（OpenAI で作ったもの）を保存する
//   文：この端末の localStorage と、Google Drive の記録ファイル（全端末共通）
"use strict";

import { BOOK } from "./book.js";

const KEY = BOOK + "-explain-v1"; // 本ごとに分ける
let E = {};
try { E = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
const listeners = new Set();
export const onExplainChange = f => listeners.add(f);

export const getExplain = id => E[id] || null;
export function putExplain(id, ex) {
  E[id] = ex;
  localStorage.setItem(KEY, JSON.stringify(E));
  for (const f of listeners) f();
}
export const allExplain = () => E;
// 同じ例文なら、新しく作ったほうを残す
export function mergeExplain(a = {}, b = {}) {
  const out = { ...a };
  for (const [id, x] of Object.entries(b)) if (!out[id] || (x.at || 0) > (out[id].at || 0)) out[id] = x;
  return out;
}
export function applyExplain(merged) {
  const next = mergeExplain(merged, E);
  const changed = JSON.stringify(next) !== JSON.stringify(E);
  if (changed) { E = next; localStorage.setItem(KEY, JSON.stringify(E)); }
  return changed;
}
