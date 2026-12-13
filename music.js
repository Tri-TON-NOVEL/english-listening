// 音楽（BGM）：選んだ mp3 をこの端末のアプリ内（IndexedDB）に保存し、英語の音声とは別に順に流す。
// 音量は「英語を 100 としたときの音楽の大きさ（0〜100%）」。英語の音量は変えない。
// iPhone・iPad ではページから audio.volume を変えられないので、Web Audio の GainNode で小さくする。
"use strict";

const DB = "uew-music", STORE = "tracks";
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((ok, ng) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, ng) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    const res = fn(s);
    t.oncomplete = () => ok(res?.result ?? res); t.onerror = () => ng(t.error);
  });
}

// 曲の一覧（中身は除く）：[{ id, name, size }]。名前順（ファイル名の番号順）
export async function listTracks() {
  const all = await tx("readonly", s => s.getAll());
  return all.map(({ id, name, size }) => ({ id, name, size }))
    .sort((a, b) => a.name.localeCompare(b.name, "ja", { numeric: true }));
}
// 選んだファイルを保存する（同じ名前・大きさのものは入れ直さない）
export async function addTracks(files) {
  const have = new Set((await listTracks()).map(t => t.name + "/" + t.size));
  let n = 0;
  for (const f of files) {
    if (!/\.mp3$/i.test(f.name) && f.type !== "audio/mpeg") continue;
    if (have.has(f.name + "/" + f.size)) continue;
    const blob = new Blob([await f.arrayBuffer()], { type: "audio/mpeg" });
    await tx("readwrite", s => s.put({ id: crypto.randomUUID(), name: f.name.replace(/\.mp3$/i, ""), size: f.size, blob }));
    n++;
  }
  navigator.storage?.persist?.(); // 端末の空きが少ないときに消されにくくする
  return n;
}
export const removeTrack = id => tx("readwrite", s => s.delete(id));
export const clearTracks = () => tx("readwrite", s => s.clear());
const getBlob = id => tx("readonly", s => s.get(id)).then(r => r?.blob);

// ---- 再生 ----
export class Music extends EventTarget {
  constructor(settings) {
    super();
    this.settings = settings;            // bgmVol（0〜100）, bgmRepeat（"off" | "all" | "one"）, bgmIndex
    this.tracks = [];
    this.index = Math.max(0, settings.bgmIndex || 0);
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.url = null; this.ctx = null; this.gain = null;
    this.audio.addEventListener("ended", () => this.onEnded());
    this.audio.addEventListener("play", () => this.emit());
    this.audio.addEventListener("pause", () => this.emit());
  }
  emit() { this.dispatchEvent(new Event("change")); }
  get playing() { return !this.audio.paused; }
  get current() { return this.tracks[this.index]; }

  async reload() {
    this.tracks = await listTracks();
    if (this.index >= this.tracks.length) this.index = 0;
    this.emit();
  }
  // 音量：Web Audio の GainNode（iPhone・iPad でも効く）。ほかの端末では audio.volume も合わせる
  applyVolume() {
    const v = Math.min(100, Math.max(0, this.settings.bgmVol ?? 30)) / 100;
    if (this.gain) this.gain.gain.value = v; else this.audio.volume = v;
  }
  ensureGain() { // ボタンを押したときに作る（音を出す許可が必要なため）
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.gain = this.ctx.createGain();
      this.ctx.createMediaElementSource(this.audio).connect(this.gain).connect(this.ctx.destination);
      this.audio.volume = 1;
    } catch { this.ctx = null; this.gain = null; }
  }
  async load(i) {
    if (!this.tracks.length) return false;
    this.index = (i + this.tracks.length) % this.tracks.length;
    this.settings.bgmIndex = this.index; this.dispatchEvent(new Event("save"));
    const blob = await getBlob(this.current.id);
    if (!blob) return false;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(blob);
    this.audio.src = this.url;
    this.emit();
    return true;
  }
  async play() {
    if (!this.tracks.length) await this.reload();
    if (!this.tracks.length) return false;
    this.ensureGain(); this.applyVolume();
    if (!this.audio.src) await this.load(this.index);
    await this.audio.play().catch(e => this.dispatchEvent(new CustomEvent("error", { detail: e.message })));
    return true;
  }
  pause() { this.audio.pause(); }
  toggle() { return this.playing ? (this.pause(), true) : this.play(); }
  async go(delta) {
    if (!this.tracks.length) return;
    const was = this.playing;
    // 前へ：3秒以上流れていれば、その曲の最初から（音楽アプリと同じ）
    if (delta < 0 && this.audio.currentTime > 3) { this.audio.currentTime = 0; return; }
    await this.load(this.index + delta);
    if (was) { this.ensureGain(); this.audio.play().catch(() => {}); }
  }
  async onEnded() {
    const r = this.settings.bgmRepeat || "all";
    if (r === "one") { this.audio.currentTime = 0; this.audio.play().catch(() => {}); return; }
    if (r === "off" && this.index >= this.tracks.length - 1) { await this.load(0); this.emit(); return; } // 最後まで流したら止まる
    await this.load(this.index + 1);
    this.audio.play().catch(() => {});
  }
  stop() { this.audio.pause(); if (this.url) { URL.revokeObjectURL(this.url); this.url = null; } this.audio.removeAttribute("src"); this.audio.load(); this.emit(); }
}
