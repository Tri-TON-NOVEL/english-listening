// 教科書・鬼シリーズの記録と、記憶したフレーズを、Google Drive（アプリ専用の場所）で全端末共通にする。
// 前回の同期のときの中身（BASE）を覚えておき、「この端末で変えたこと」だけを、ほかの端末の記録に重ねる。
// こうすると、消した記録がほかの端末から戻ってこない。
"use strict";
import { syncBooksFile } from "./drive.js";

const BASE = "books-synced-v1";
const KEYS = ["grammar-book-reads-v1", "grammar-lab-v1", "writing-lab-v1", "idioms-lab-v1", "listening-lab-v1", "oniq-lab-v1", "phrases-v1"];
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
// 記憶したフレーズは並び（配列）なので、1件ずつ比べられるよう id を名前にした形に直す
const current = () => Object.fromEntries(KEYS.map(k => { const v = read(k); return [k, Array.isArray(v) ? Object.fromEntries(v.map(p => [p.id, p])) : v || {}]; }));
const write = (k, v) => localStorage.setItem(k, JSON.stringify(k === "phrases-v1" ? Object.values(v).sort((a, b) => a.id - b.id) : v));

const isMap = v => !!v && typeof v === "object" && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isMap(a) || !isMap(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => k in b && same(a[k], b[k]));
}
const empty = v => v == null || v === false || v === "" || (typeof v === "object" && !Object.keys(v).length);
// base: 前回の同期 / mine: この端末 / theirs: Drive
export function merge3(base, mine, theirs) {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (isMap(mine) && isMap(theirs)) {
    const out = {}, b = isMap(base) ? base : {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = merge3(b[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
    return out;
  }
  if (Array.isArray(mine) || Array.isArray(theirs)) { // 日時の並び：この端末で足した分を足し、消した分を消す
    const m = mine || [], t = theirs || [], b = Array.isArray(base) ? base : [];
    const out = [...new Set([...t.filter(x => !b.includes(x) || m.includes(x)), ...m.filter(x => !b.includes(x) || t.includes(x))])].sort((x, y) => x - y);
    return out.length ? out : undefined;
  }
  return empty(mine) && !empty(theirs) && base === undefined ? theirs : mine; // 両方で変えたときは、この端末のほうを残す
}
export const unsentBooks = () => !same(current(), { ...Object.fromEntries(KEYS.map(k => [k, {}])), ...read(BASE) });

// 同期して、この端末の記録が変わったら true
export async function syncBooks(token) {
  const start = current();
  let merged;
  await syncBooksFile(token, start, (remote, local) => {
    const base = remote.data ? read(BASE) || {} : {}; // Drive に記録が無ければ（消した・初めて）、この端末の記録をそのまま送る
    merged = merge3(base, local, remote.data || {}) || {};
    return remote.data && same(merged, remote.data) ? remote : { v: 1, data: merged };
  });
  // 通信の間に変わった分を重ねてから書く
  const now = current(); let touched = false;
  for (const k of KEYS) { const v = merge3(start[k], now[k], merged[k] || {}) || {}; if (!same(v, now[k])) { write(k, v); touched = true; } }
  localStorage.setItem(BASE, JSON.stringify(merged));
  if (touched) dispatchEvent(new Event("books-synced"));
  return touched;
}
