// 例文の文構造の解説（OpenAI で作ったもの）を保存する
//   文：この端末の localStorage と、Google Drive の記録ファイル（全端末共通）
//   読み上げ音声：この端末の Cache Storage（端末ごとに、初めて聞くときに作る）
"use strict";

const KEY = "uew-explain-v1";
const AUDIO = "uew-explain-audio-v1";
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

// 読み上げ音声（解説の作成時刻ごとに保存。解説を作り直したら音声も作り直す）
const audioKey = (id, ex) => `./_explain/${encodeURIComponent(id)}-${ex.at}.mp3`;
export async function getExplainAudio(id, ex) {
  const r = await (await caches.open(AUDIO)).match(audioKey(id, ex));
  return r ? r.blob() : null;
}
export async function putExplainAudio(id, ex, blob) {
  await (await caches.open(AUDIO)).put(audioKey(id, ex), new Response(blob, { headers: { "Content-Type": "audio/mpeg" } }));
}
