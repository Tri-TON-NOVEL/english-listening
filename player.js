// 再生エンジン
// iPhone / iPad は画面ロック中にタイマーや音声合成が止まるため、
// 「英語音声 → 間（無音）→ 日本語音声 → 間 …」を数分ぶん1本の音声（WAV）につなげて、1つの <audio> で流す。
// 鳴り続けている限りロック中も止まらず、ロック画面・イヤホンから操作できる。
"use strict";

import { audioBytes } from "./data.js";
import { lvOf } from "./book.js";
export { wordJa } from "./text.js";

const SR = 22050;              // つなげた音声のサンプリング周波数
const FIRST_CHUNK_SEC = 25;    // 再生開始を速くするため、最初の1本は短く
const CHUNK_SEC = 180;         // 2本目以降の長さの目安

export const defaultSettings = {
  enRate: 1.0,       // 英語の速さ 0.5〜3.0
  jaRate: 1.0,       // 日本語の速さ 0.5〜3.0
  readMode: "both",  // both: 英→日 / en: 英のみ / ja: 日のみ
  gapEnJa: 0.5,      // 英語と日本語の間（秒）
  interval: 1.5,     // 次の項目までの間（秒）
  repeat: 1,         // 1項目の繰り返し回数
  continuous: true,  // 次の項目へ自動で進む
  loop: false,       // 最後まで行ったら最初に戻る
  wordJaScope: "first", // 単語の日本語: first=最初の意味 / all=すべての意味
  sentenceTake: 1    // 例文の英語音声: 1回目 / 2回目の読み上げ
};

// ---- 音声の読み込み（デコード結果を少しだけ覚えておく） ----
let decodeCtx = null;
const bufCache = new Map(); // url -> Promise<Float32Array>
async function loadPcm(file, kind) {
  const url = kind + "/" + file;
  if (bufCache.has(url)) { const p = bufCache.get(url); bufCache.delete(url); bufCache.set(url, p); return p; }
  const p = (async () => {
    const ab = await audioBytes(file, kind);
    decodeCtx ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, SR);
    const buf = await new Promise((res, rej) => { const q = decodeCtx.decodeAudioData(ab, res, rej); q?.catch?.(rej); });
    return buf.getChannelData(0).slice();
  })();
  p.catch(() => bufCache.delete(url));
  bufCache.set(url, p);
  while (bufCache.size > 24) bufCache.delete(bufCache.keys().next().value);
  return p;
}

// ---- 音程を変えずに長さだけ変える（WSOLA） ----
// factor = 出力の長さ / 入力の長さ
function stretch(x, factor) {
  if (Math.abs(factor - 1) < 0.02 || x.length < 4096) return x;
  const N = 1024, Hs = N / 2, Ha = Hs / factor, delta = 256;
  const L = Math.round(x.length * factor);
  const y = new Float32Array(L + N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  let prev = 0;
  for (let k = 0; k * Hs < L; k++) {
    const nominal = Math.round(k * Ha);
    let pos = Math.min(nominal, x.length - N);
    if (k > 0) {
      const nat = prev + Hs; // 前のフレームの自然な続き
      let best = -Infinity;
      const lo = Math.max(0, nominal - delta), hi = Math.min(x.length - N, nominal + delta);
      if (nat + N <= x.length) {
        for (let c = lo; c <= hi; c += 4) {
          let s = 0;
          for (let i = 0; i < N; i += 8) s += x[c + i] * x[nat + i];
          if (s > best) { best = s; pos = c; }
        }
      }
    }
    if (pos < 0) break;
    const o = k * Hs;
    for (let i = 0; i < N; i++) y[o + i] += win[i] * x[pos + i];
    prev = pos;
  }
  return y.subarray(0, L);
}

// ---- WAV にする ----
function toWav(f32) {
  const n = f32.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: "audio/wav" });
}

// ---- 1項目の英語・日本語の区間 ----
function clipsOf(item, st) {
  let en = null, ja = null;
  if (item.kind === "sentence") {
    const a = item.s.audio;
    if (a) en = st.sentenceTake === 2 && a.start2 != null ? { file: a.file, start: a.start2, end: a.end2 } : { file: a.file, start: a.start, end: a.end };
    ja = item.s.jaAudio || null;
  } else {
    en = item.w.audio || null;
    ja = (st.wordJaScope === "all" ? item.w.jaAudioAll : item.w.jaAudio) || null;
  }
  return { en, ja };
}

async function cut(clip, kind, pre, post) {
  const pcm = await loadPcm(clip.file, kind);
  const a = Math.max(0, Math.round((clip.start - pre) * SR)), b = Math.min(pcm.length, Math.round((clip.end + post) * SR));
  return pcm.subarray(a, b);
}

// 項目のレベル（例文は番号から、単語はそのまま）と、そのレベルの最初・最後の位置
const levelOf = it => it?.kind === "sentence" ? lvOf(it.s.from) : it?.w?.level;
function levelBounds(items, i) { const lv = levelOf(items[i]); let a = i, b = i; while (a > 0 && levelOf(items[a - 1]) === lv) a--; while (b < items.length - 1 && levelOf(items[b + 1]) === lv) b++; return [a, b]; }

// items[from..] から音声を1本につなげる。
// timeline: [{ t0, t1, index, step }]（t は WAV 上の秒。step は "en" / "ja" / "item"＝項目全体）
async function buildChunk(items, from, st, maxSec, signal, single = false) {
  const parts = [], timeline = [];
  let len = 0, index = from;
  // 間は実際の秒数になるように、再生速度（英語の速さ）ぶん長くしておく
  const silence = sec => { const n = Math.round(sec * st.enRate * SR); if (n > 0) { parts.push(new Float32Array(n)); len += n; } };
  const push = (pcm, idx, step) => { timeline.push({ t0: len / SR, t1: (len + pcm.length) / SR, index: idx, step }); parts.push(pcm); len += pcm.length; };
  while (index < items.length) {
    if (signal?.aborted) return null;
    const item = items[index];
    const { en, ja } = clipsOf(item, st);
    const t0 = len / SR;
    for (let r = 0; r < Math.max(1, st.repeat); r++) {
      if (r > 0) silence(st.interval);
      const useEn = st.readMode !== "ja" && en, useJa = st.readMode !== "en" && ja;
      if (useEn) push(await cut(en, "en", 0.03, 0.06), index, "en");
      if (useEn && useJa) silence(st.gapEnJa);
      // 日本語は全体の再生速度（英語の速さ）で速くなるので、日本語の速さになるよう長さを調整しておく
      if (useJa) push(stretch(await cut(ja, "ja", 0, 0), st.enRate / st.jaRate), index, "ja");
    }
    if (len / SR === t0) silence(0.3); // 音声がない項目も一瞬は表示する
    timeline.push({ t0, t1: len / SR, index, step: "item" });
    if (!st.loopOne || single) index++; // 1つだけ繰り返すときは、同じ項目をつなげ続ける
    if (st.loopLevel && !single && (index >= items.length || levelOf(items[index]) !== levelOf(item))) index = levelBounds(items, index - 1)[0]; // レベル内でくり返す：レベルの終わりで、そのレベルの最初へ
    if (single || (!st.continuous && !st.loopOne && !st.loopLevel && !st.loop)) { index = -1; break; } // リピート中は自動で進む
    if (index >= items.length && st.loop) index = 0;
    if (index >= items.length) { index = -1; break; }
    silence(st.interval);
    if (len / SR / st.enRate >= maxSec) break;
  }
  const out = new Float32Array(len);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return { blob: toWav(out), timeline, nextIndex: index };
}

export class Player extends EventTarget {
  constructor(settings) {
    super();
    this.settings = settings;
    this.items = [];
    this.index = 0;
    this.playing = false;
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.once = new Audio();
    this.chunk = null;      // 再生中の1本 { url, timeline, nextIndex }
    this.next = null;       // 次の1本（先に作っておく）Promise
    this.ctrl = null;
    this.dirty = false;     // 設定が変わったら作り直す
    this.switching = false;
    this.lastStep = null;
    this.audio.addEventListener("timeupdate", () => this.sync());
    this.audio.addEventListener("ended", () => this.onEnded());
    // ロック画面・コントロールセンターからの一時停止/再開にも合わせる
    this.audio.addEventListener("pause", () => { if (this.playing && !this.audio.ended && !this.switching) { this.playing = false; this.emit("state"); this.setStep(null); } });
    this.audio.addEventListener("play", () => { if (!this.playing) { this.playing = true; this.emit("state"); } });
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  get current() { return this.items[this.index]; }

  setItems(items, index = 0) {
    this.stop();
    this.items = items;
    this.index = Math.min(Math.max(0, index), Math.max(0, items.length - 1));
    this.emit("card");
  }

  // 設定が変わったとき（再生中なら今の項目から作り直す）
  settingsChanged() {
    this.dirty = true;
    if (this.playing) this.startAt(this.index);
  }

  play() {
    if (!this.items.length) return;
    // 一時停止からの再開
    if (this.chunk && !this.dirty && !this.audio.ended) {
      this.audio.play().catch(e => this.emit("error", e.message));
      return;
    }
    this.startAt(this.index);
  }

  pause() { this.audio.pause(); this.once.pause(); }
  toggle() { this.playing ? this.pause() : this.play(); }

  stop() {
    this.ctrl?.abort(); this.ctrl = null;
    this.audio.pause();
    this.once.pause();
    this.dropChunks();
    if (this.playing) { this.playing = false; this.emit("state"); }
    this.setStep(null);
  }

  dropChunks() {
    if (this.chunk?.url) URL.revokeObjectURL(this.chunk.url);
    this.chunk = null;
    this.next?.then(c => c && URL.revokeObjectURL(c.url)).catch(() => {});
    this.next = null;
  }

  go(delta) {
    if (!this.items.length) return;
    const n = this.items.length;
    let i = this.settings.loop ? (this.index + delta + n) % n : Math.min(n - 1, Math.max(0, this.index + delta));
    if (this.settings.loopLevel) { const [a, b] = levelBounds(this.items, this.index), m = b - a + 1; i = a + ((this.index - a + delta) % m + m) % m; } // レベル内で回る
    this.jump(i, this.playing);
  }

  jump(index, autoplay = false) {
    this.stop();
    this.index = Math.min(Math.max(0, index), this.items.length - 1);
    this.emit("card");
    if (autoplay) this.startAt(this.index);
  }

  async make(from, maxSec, signal) {
    const c = await buildChunk(this.items, from, this.settings, maxSec, signal);
    if (!c) return null;
    c.url = URL.createObjectURL(c.blob);
    return c;
  }

  async startAt(index) {
    this.ctrl?.abort();
    const ctrl = this.ctrl = new AbortController();
    this.switching = true;
    this.audio.pause();
    this.switching = false;
    this.dropChunks();
    this.dirty = false;
    if (!this.playing) { this.playing = true; this.emit("state"); }
    this.emit("status", "準備中…");
    try {
      const c = await this.make(index, FIRST_CHUNK_SEC, ctrl.signal);
      if (!c || ctrl.signal.aborted) return;
      await this.load(c, ctrl);
      this.emit("status", "");
    } catch (e) {
      if (!ctrl.signal.aborted) { this.playing = false; this.emit("state"); this.emit("status", ""); this.emit("error", e.message); }
    }
  }

  async load(c, ctrl) {
    this.chunk = c;
    this.switching = true;
    try {
      this.audio.src = c.url;
      this.audio.preservesPitch = true; this.audio.webkitPreservesPitch = true;
      this.audio.defaultPlaybackRate = this.settings.enRate;
      this.audio.playbackRate = this.settings.enRate;
      await this.audio.play();
      this.audio.playbackRate = this.settings.enRate;
    } finally { this.switching = false; }
    // 次の1本を先に作っておく（ロック中のつなぎ目を短くするため）
    if (c.nextIndex >= 0 && !ctrl.signal.aborted) {
      this.next = this.make(c.nextIndex, CHUNK_SEC, ctrl.signal);
      this.next.catch(() => {});
    }
    this.sync();
  }

  async onEnded() {
    const prev = this.chunk, ctrl = this.ctrl;
    if (!this.next || !ctrl) { // 最後まで再生した
      this.chunk = null;
      this.playing = false; this.emit("state"); this.setStep(null);
      return;
    }
    try {
      const c = await this.next;
      this.next = null;
      if (!c || ctrl.signal.aborted) return;
      if (prev?.url) URL.revokeObjectURL(prev.url);
      await this.load(c, ctrl);
    } catch (e) { this.playing = false; this.emit("state"); this.emit("error", e.message); }
  }

  // 再生位置から、いまの項目と英語/日本語を求めて画面に知らせる
  sync() {
    const c = this.chunk; if (!c) return;
    const t = this.audio.currentTime;
    let item = null, step = null;
    for (const e of c.timeline) {
      if (e.step === "item") { if (!item && t >= e.t0 && t < e.t1) item = e; }
      else if (t >= e.t0 && t < e.t1) step = e.step;
    }
    // 項目と項目の間（無音）は、次の項目を出しておく
    if (!item) item = c.timeline.find(e => e.step === "item" && e.t0 > t) || null;
    if (item && item.index !== this.index) { this.index = item.index; this.emit("card"); }
    this.setStep(this.playing ? step : null);
  }

  setStep(s) { if (s !== this.lastStep) { this.lastStep = s; this.emit("step", s); } }

  // 1項目の英語だけを流す（例文の中の単語の 🔊 など）。連続再生は一時停止する
  async playOnce(item, readMode = "en") {
    this.pause();
    const st = { ...this.settings, readMode, repeat: 1, continuous: false };
    try {
      const c = await buildChunk([item], 0, st, 0, null, true);
      if (this.once.src) URL.revokeObjectURL(this.once.src);
      this.once.src = URL.createObjectURL(c.blob);
      this.once.preservesPitch = true; this.once.webkitPreservesPitch = true;
      this.once.playbackRate = st.enRate;
      await this.once.play();
      this.once.playbackRate = st.enRate;
    } catch (e) { this.emit("error", e.message); }
  }
}
