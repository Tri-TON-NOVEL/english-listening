// Google Drive 連携
// 書籍データは個人の Google Drive の「アプリ専用領域」（appDataFolder。Drive の一覧には出ない）にだけ置く。
//   PC:     dist フォルダと Sounds フォルダを選ぶ → レベル×英/日 ごとにファイルをつなげ、「送れる大きさ」に切ってアップロード
//   iPhone: 切ったものをダウンロードしてつなぎ直し → 1ファイルずつに分けて端末（Cache Storage）に保存 → オフラインで再生
// 回線によっては大きな送信だけが途中で切られるため、送る前に通る大きさ（4MB〜256KB）を確かめてから送る。
"use strict";

import { STORE, dataKey, audioKey } from "./data.js";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const PREFIX = "uew-";
const MANIFEST = PREFIX + "manifest.json";   // 小さな目印ファイル（本体の manifest の場所だけを書く）
const STATE_KEY = "uew-book-state";
const MODE_KEY = "uew-send-mode";            // 前回通った送り方 { size, via }
export const CLIENT_KEY = "uew-drive-client";
const SIZES = [4096, 2048, 1024, 512, 256].map(k => k * 1024);

// ---- 認証（Google Identity Services のトークン。ページを開いている間は使い回す） ----
let granted = null; // { clientId, token, expires }
export function authorize(clientId) {
  if (granted?.clientId === clientId && Date.now() < granted.expires) return Promise.resolve(granted.token);
  const again = granted?.clientId === clientId;
  return new Promise((resolve, reject) => {
    const oauth = window.google?.accounts?.oauth2;
    if (!oauth) { reject(new Error("Googleの認証を読み込めません。通信を確認してページを再読み込みしてください。")); return; }
    oauth.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      include_granted_scopes: false,
      callback(res) {
        if (!res.access_token || !oauth.hasGrantedAllScopes(res, SCOPE)) { reject(new Error("Google Driveへのアクセスが許可されませんでした。")); return; }
        const sec = Number(res.expires_in) || 3600;
        granted = { clientId, token: res.access_token, expires: Date.now() + Math.max(0, sec - 120) * 1000 };
        resolve(res.access_token);
      },
      error_callback() { reject(new Error("Googleの認証画面を開けないか、認証が中断されました。")); }
    }).requestAccessToken({ prompt: again ? "" : "select_account" });
  });
}

const authError = () => Object.assign(new Error("Googleの認証が切れました。もう一度押してください（済んだ分は続きから進みます）。"), { status: 401 });

async function api(url, token, options = {}) {
  const r = await fetch(url, { ...options, cache: "no-store", headers: { ...options.headers, Authorization: "Bearer " + token } });
  if (!r.ok) {
    if (r.status === 401) { granted = null; throw authError(); }
    throw Object.assign(new Error("Google Driveとの通信に失敗しました（HTTP " + r.status + "）。"), { status: r.status });
  }
  return r;
}

async function listFiles(token) {
  const files = [];
  let pageToken = "";
  do {
    const p = new URLSearchParams({ spaces: "appDataFolder", q: `name contains '${PREFIX}' and trashed = false`,
      fields: "nextPageToken,files(id,name,size,createdTime,appProperties)", pageSize: "1000", orderBy: "createdTime desc" });
    if (pageToken) p.set("pageToken", pageToken);
    const j = await (await api(API + "?" + p, token)).json();
    files.push(...j.files); pageToken = j.nextPageToken || "";
  } while (pageToken);
  return files;
}

// ---- 1つのファイルを送る（マルチパート。1回の通信で送り終える）----
// via: "xhr"（進み具合が分かる）/ "fetch"。sig: 中身の印（次回は同じものを送らずに済むように appProperties に付ける）
function send(token, name, blob, { sig = "", via = "xhr", timeout = 120000, onProgress = null } = {}) {
  const meta = { name, parents: ["appDataFolder"] };
  if (sig) meta.appProperties = { sig };
  const b = "uew" + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${b}\r\nContent-Type: application/octet-stream\r\n\r\n`, blob, `\r\n--${b}--\r\n`
  ]);
  const url = UPLOAD + "?uploadType=multipart&fields=id";
  const headers = { Authorization: "Bearer " + token, "Content-Type": "multipart/related; boundary=" + b };
  const fail = (status, text) => {
    if (status === 401) { granted = null; return authError(); }
    let detail = ""; try { detail = JSON.parse(text).error?.message || ""; } catch {}
    return Object.assign(new Error(`アップロードに失敗しました（HTTP ${status}${detail ? "：" + detail : ""}）。`), { status });
  };
  if (via === "fetch") {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    return fetch(url, { method: "POST", headers, body, signal: ctrl.signal, cache: "no-store" })
      .then(async r => { const text = await r.text(); if (!r.ok) throw fail(r.status, text); return JSON.parse(text).id; })
      .catch(e => { if (e.status) throw e; throw new Error(e.name === "AbortError" ? "アップロードが進まなくなりました。" : "アップロードの通信ができませんでした。"); })
      .finally(() => clearTimeout(t));
  }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.timeout = timeout;
    if (onProgress) x.upload.onprogress = e => onProgress(Math.min(blob.size, e.loaded));
    x.onload = () => x.status >= 200 && x.status < 300 ? resolve(JSON.parse(x.responseText).id) : reject(fail(x.status, x.responseText));
    x.onerror = () => reject(new Error("アップロードの通信ができませんでした。"));
    x.ontimeout = () => reject(new Error("アップロードが進まなくなりました。"));
    x.send(body);
  });
}

async function remove(token, id) { try { await api(API + "/" + id, token, { method: "DELETE" }); } catch {} }

// ---- 送れる大きさ・送り方を確かめる ----
// 大きい順に試し、最初に通ったものを使う。log があれば1つずつ結果を書く
export async function findSendMode(token, log = null, startSize = SIZES[0]) {
  const filler = new Uint8Array(SIZES[0]);
  for (let i = 0; i < filler.length; i++) filler[i] = (i * 2654435761) >>> 24; // 圧縮されにくい中身
  for (const size of SIZES.filter(s => s <= startSize)) {
    for (const via of ["xhr", "fetch"]) {
      const t0 = performance.now();
      try {
        const id = await send(token, PREFIX + "probe.bin", new Blob([filler.subarray(0, size)]), { via, timeout: 45000 });
        log?.(`OK  ${kb(size)} を送る（${via}）：${((performance.now() - t0) / 1000).toFixed(1)} 秒`);
        await remove(token, id);
        const mode = { size, via };
        localStorage.setItem(MODE_KEY, JSON.stringify(mode));
        return mode;
      } catch (e) {
        if (e.status === 401 || e.status === 403) throw e;
        log?.(`NG  ${kb(size)} を送る（${via}）：${e.message}（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
      }
    }
  }
  throw new Error("256KB の送信も通りませんでした。セキュリティソフトやプロキシの設定を確認するか、別の回線（スマホのテザリングなど）で試してください。");
}

// 単語データ・manifest は圧縮して送る
async function gzip(blob) {
  if (!("CompressionStream" in window)) return null;
  return new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(blob) {
  return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
}

// 通信が切れたときは少し待って何回かやり直す（認証切れ・権限なしはやり直さない）
async function retry(fn, onWait, tries = 5) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries || e.status === 401 || e.status === 403 || e.noRetry) throw e;
      const sec = [3, 8, 15, 30][i - 1] || 30;
      onWait?.(`${e instanceof TypeError ? "通信が切れました。" : e.message} ${sec}秒後にやり直します（${i}/${tries - 1}）…`);
      await new Promise(r => setTimeout(r, sec * 1000));
    }
  }
}

async function hash(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 20).map(b => b.toString(16).padStart(2, "0")).join("");
}

const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + "MB";
const kb = n => n >= 1048576 ? (n / 1048576) + "MB" : (n / 1024) + "KB";

// 小さなファイル（単語データ・manifest）を、送れる大きさに切って送る。返り値: [[id, size], ...]
async function putSmall(token, name, blob, mode, progress) {
  const pieces = [];
  for (let off = 0, i = 1; off < blob.size; off += mode.size, i++) {
    const part = blob.slice(off, off + mode.size);
    const id = await retry(() => send(token, `${name}.${String(i).padStart(3, "0")}`, part, { via: mode.via }), msg => progress?.(msg));
    pieces.push([id, part.size]);
  }
  return pieces;
}
async function getPieces(token, pieces, onBytes = null) {
  const total = pieces.reduce((a, p) => a + p[1], 0);
  const buf = new Uint8Array(total);
  let off = 0;
  for (const [id, size] of pieces) {
    const start = off;
    await retry(async () => {
      off = start;
      const r = await api(API + "/" + id + "?alt=media", token);
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (off + value.length > start + size) throw new Error("ダウンロードしたデータの大きさが合いません。");
        buf.set(value, off); off += value.length;
        onBytes?.(off);
      }
      if (off !== start + size) throw new Error("ダウンロードが途中で切れました。");
    }, msg => onBytes?.(off, msg));
  }
  return buf;
}

// 目印ファイル → 本体の manifest
async function latestManifest(token) {
  const files = await retry(() => listFiles(token));
  const m = files.find(f => f.name === MANIFEST);
  if (!m) return null;
  let j = await retry(async () => (await api(API + "/" + m.id + "?alt=media", token)).json());
  if (j.pointer) { // 本体は切って圧縮して置いてある
    const raw = new Blob([await getPieces(token, j.pieces)]);
    j = JSON.parse(await (await gunzip(raw)).text());
  }
  return { id: m.id, ...j };
}

// ================= PC → Drive =================
// distFiles: dist フォルダの File 一覧、soundFiles: Sounds フォルダの File 一覧
export async function uploadFromPc(token, distFiles, soundFiles, progress) {
  const dataFile = distFiles.find(f => f.name === "data.json" && !/\/ja\//.test(f.webkitRelativePath || ""));
  if (!dataFile) throw new Error("dist フォルダに data.json がありません。");
  const data = JSON.parse(await dataFile.text());
  delete data.audioPaths; // PC の中の場所は不要
  const en = new Map(soundFiles.filter(f => /\.mp3$/i.test(f.name)).map(f => [f.name, f]));
  const ja = new Map(distFiles.filter(f => /\.m4a$/i.test(f.name)).map(f => [f.name, f]));

  // ファイル → レベル（最初に出てきた単語・例文のレベル）
  const level = { en: new Map(), ja: new Map() };
  const note = (kind, a, lv) => { if (a?.file && !level[kind].has(a.file)) level[kind].set(a.file, lv); };
  for (const w of data.words) { note("en", w.audio, w.level); note("ja", w.jaAudio, w.level); note("ja", w.jaAudioAll, w.level); }
  for (const s of data.sentences) { const lv = Math.ceil(s.from / 1000); note("en", s.audio, lv); note("ja", s.jaAudio, lv); }
  const missing = [];
  for (const [kind, map] of [["en", en], ["ja", ja]]) for (const f of level[kind].keys()) if (!map.has(f)) missing.push(f);
  if (missing.length) throw new Error(`選んだフォルダに無い音声が ${missing.length} 件あります（例: ${missing.slice(0, 3).join(", ")}）。dist と Sounds のフォルダを選んでください。`);

  // 送れる大きさを確かめる（前回通った大きさから）
  progress("送れる大きさを確かめています…");
  let saved = null; try { saved = JSON.parse(localStorage.getItem(MODE_KEY) || "null"); } catch {}
  const mode = await findSendMode(token, null, saved?.size || SIZES[0]);

  // レベル×英/日 ごとに、ファイルをつなげたもの（グループ）を作り、mode.size ごとに切る
  const groups = [];
  for (let lv = 1; lv <= 12; lv++) for (const kind of ["en", "ja"]) {
    const names = [...level[kind]].filter(([, l]) => l === lv).map(([n]) => n).sort();
    if (!names.length) continue;
    const src = kind === "en" ? en : ja;
    let off = 0; const files = [], blobs = [];
    for (const n of names) { const f = src.get(n); files.push([n, off, f.size]); off += f.size; blobs.push(f); }
    const name = `L${String(lv).padStart(2, "0")}-${kind}`;
    const gsig = await hash(name + "|" + files.map(f => f[0] + ":" + f[2]).join("|"));
    groups.push({ name, level: lv, kind, size: off, files, src: blobs, gsig });
  }

  // 前回までに送り終えた切れ端（途中で止まった回の分も含む）は送らない
  const existing = await retry(() => listFiles(token), msg => progress(msg));
  const done = new Map();
  for (const f of existing) if (f.appProperties?.sig) done.set(f.appProperties.sig + "#" + f.size, f.id);

  const plan = [];
  for (const g of groups) {
    g.pieces = [];
    for (let off = 0, i = 1; off < g.size; off += mode.size, i++) {
      const size = Math.min(mode.size, g.size - off);
      const sig = await hash(`${g.gsig}|${mode.size}|${i}`);
      const piece = [done.get(sig + "#" + size) || null, size];
      g.pieces.push(piece);
      if (!piece[0]) plan.push({ g, piece, off, size, sig, i });
    }
  }
  const total = plan.reduce((a, p) => a + p.size, 0);
  let sent = 0, n = 0;
  for (const p of plan) {
    n++;
    const where = `${n}/${plan.length}（レベル${p.g.level} ${p.g.kind === "en" ? "英語" : "日本語"}）`;
    // この切れ端にかかるファイルの部分を読む（読めなければ、どのファイルかを示して止める）
    const parts = [];
    for (let k = 0; k < p.g.files.length; k++) {
      const [fname, fo, fs] = p.g.files[k];
      const a = Math.max(p.off, fo), b = Math.min(p.off + p.size, fo + fs);
      if (a >= b) continue;
      const f = p.g.src[k];
      try { parts.push(await f.slice(a - fo, b - fo).arrayBuffer()); }
      catch (e) { throw new Error(`ファイルを読めません：${f.webkitRelativePath || fname}（${e.name}）。フォルダを選び直してください。`); }
    }
    const blob = new Blob(parts);
    if (blob.size !== p.size) throw new Error(`ファイルの大きさが変わっています（${p.g.name}）。フォルダを選び直してください。`);
    try {
      p.piece[0] = await retry(
        () => send(token, `${PREFIX}${p.g.name}-${mode.size / 1024}k-${String(p.i).padStart(4, "0")}.bin`, blob,
          { sig: p.sig, via: mode.via, onProgress: k => progress(`音声をアップロード中 ${where}  ${mb(sent + k)} / ${mb(total)}`, (sent + k) / total) }),
        msg => progress(`${msg}（${where}）`));
    } catch (e) {
      localStorage.removeItem(MODE_KEY); // 次に押したときは大きさを確かめ直す
      e.message += `（${where}、${kb(mode.size)} ずつ送信中）`;
      throw e;
    }
    sent += p.size;
    progress(`音声をアップロード中 ${where}  ${mb(sent)} / ${mb(total)}`, sent / total);
  }

  progress("単語データをアップロード中…", 1);
  const rawData = new Blob([JSON.stringify(data)], { type: "application/json" });
  const zipped = await gzip(rawData);
  const dataBlob = zipped || rawData;
  const dataPieces = await putSmall(token, PREFIX + "data", dataBlob, mode, progress);

  const packs = [];
  for (const g of groups) packs.push({ name: g.name, level: g.level, kind: g.kind, size: g.size, files: g.files,
    pieces: g.pieces, sig: await hash(g.pieces.map(p => p[0]).join(",")) });
  const manifest = {
    version: 2, built: data.built, uploaded: new Date().toISOString(),
    words: data.words.length, sentences: data.sentences.length,
    data: { pieces: dataPieces, size: dataBlob.size, gzip: !!zipped },
    packs
  };
  // manifest 本体は大きいので圧縮して切り、目印ファイルにはその場所だけを書く
  const mz = await gzip(new Blob([JSON.stringify(manifest)]));
  const mPieces = await putSmall(token, PREFIX + "manifest-body", mz, mode, progress);
  const pointerId = await retry(() => send(token, MANIFEST, new Blob([JSON.stringify({ pointer: true, pieces: mPieces, uploaded: manifest.uploaded })]), { via: mode.via }), msg => progress(msg));

  // 使わなくなった古いファイルを消す
  progress("古いファイルを片付けています…", 1);
  const keep = new Set([pointerId, ...mPieces.map(p => p[0]), ...dataPieces.map(p => p[0]), ...groups.flatMap(g => g.pieces.map(p => p[0]))]);
  for (const f of await listFiles(token)) if (!keep.has(f.id)) await remove(token, f.id);
  const totalSize = groups.reduce((a, g) => a + g.size, 0) + dataBlob.size;
  return `Google Drive に保存しました（単語 ${manifest.words}・例文 ${manifest.sentences}・音声 計 ${mb(totalSize)}、${kb(mode.size)} ずつ。今回送ったのは ${mb(sent)}）。`;
}

// ================= Drive → 端末 =================
export function deviceState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch { return null; }
}

// levels: 取り込むレベル（例: [1,2,3]。省略で全部）
export async function downloadToDevice(token, progress, levels = null) {
  const m = await latestManifest(token);
  if (!m) throw new Error("Google Drive にデータがありません。先に PC からアップロードしてください。");
  if (navigator.storage?.persist) { try { await navigator.storage.persist(); } catch {} }
  const cache = await caches.open(STORE);
  // 以前の形式（1パック＝1ファイル）も読めるようにそろえる
  for (const p of m.packs) { p.pieces ||= [[p.id, p.size]]; p.sig ||= p.id; }
  const prev = deviceState();
  // 取り込み済みの記録は、今の manifest にある同じ中身（sig）の分だけ残す
  const sigs = new Map(m.packs.map(p => [p.name, p.sig]));
  const packsDone = Object.fromEntries(Object.entries(prev?.packs || {}).filter(([name, p]) => sigs.get(name) === p.sig));
  const state = { built: m.built, uploaded: m.uploaded, packs: packsDone };

  progress("単語データをダウンロード中…", 0);
  const dpieces = m.data.pieces || [[m.data.id, m.data.size]];
  let dblob = new Blob([await getPieces(token, dpieces)]);
  if (m.data.gzip) dblob = await gunzip(dblob);
  await cache.put(dataKey, new Response(dblob, { headers: { "Content-Type": "application/json" } }));
  localStorage.setItem(STATE_KEY, JSON.stringify(state));

  const want = m.packs.filter(p => !levels || levels.includes(p.level));
  const todo = want.filter(p => state.packs[p.name]?.sig !== p.sig);
  const total = todo.reduce((a, p) => a + p.size, 0);
  let got = 0, n = 0;
  for (const p of todo) {
    n++;
    const label = `音声をダウンロード中 ${n}/${todo.length}（レベル${p.level} ${p.kind === "en" ? "英語" : "日本語"}）`;
    const buf = await getPieces(token, p.pieces, (off, msg) => progress(msg ? `${msg}（${label}）` : `${label}  ${mb(got + off)} / ${mb(total)}`, (got + off) / total));
    const type = p.kind === "en" ? "audio/mpeg" : "audio/mp4";
    for (const [name, o, size] of p.files) {
      await cache.put(audioKey(name, p.kind), new Response(new Blob([buf.subarray(o, o + size)], { type }), { headers: { "Content-Type": type } }));
    }
    got += p.size;
    state.packs[p.name] = { sig: p.sig, level: p.level, kind: p.kind, size: p.size };
    localStorage.setItem(STATE_KEY, JSON.stringify(state)); // 1グループごとに記録（途中で止まっても続きから）
  }
  const have = Object.values(state.packs).reduce((a, p) => a + p.size, 0);
  return todo.length ? `取り込みました（音声 ${mb(got)}。この端末の音声は計 ${mb(have)}）。` : "この端末は最新です。";
}

export async function clearDevice() {
  await caches.delete(STORE);
  localStorage.removeItem(STATE_KEY);
}

// ================= 接続テスト =================
// 認証 → 一覧 → 小さなファイルを送る → 読み出す → 消す → 送れる大きさ → 選んだファイルの読み取り を順に試す
export async function diagnose(clientId, log, files = []) {
  const step = async (label, fn) => {
    try { const r = await fn(); log(`OK  ${label}${r ? "：" + r : ""}`); return true; }
    catch (e) { log(`NG  ${label}：${e.name === "TypeError" ? "通信できない（" + e.message + "）" : e.message}`); return false; }
  };
  log(`アプリ: ${location.origin}${location.pathname}`);
  log(`ブラウザ: ${navigator.userAgent}`);
  log(`クライアントID: ${clientId ? clientId.slice(0, 12) + "…" + clientId.slice(-28) : "（未入力）"}`);
  if (!clientId.endsWith(".apps.googleusercontent.com")) { log("NG  クライアントIDの形式が違います（.apps.googleusercontent.com で終わるはず）"); return; }
  if (!await step("Google認証の部品の読み込み", async () => { if (!window.google?.accounts?.oauth2) throw new Error("読み込めていません（通信や広告ブロックを確認）"); })) return;
  let token = null;
  if (!await step("Googleの認証（ログインと許可）", async () => { token = await authorize(clientId); })) return;
  if (!await step("Drive のアプリ専用領域の一覧", async () => `${(await listFiles(token)).length} 件`)) return;
  const body = new Blob(["uew connection test " + new Date().toISOString()]);
  let id = null;
  if (!await step("小さなファイルを送る", async () => { id = await send(token, PREFIX + "test.txt", body); return "id " + id.slice(0, 8) + "…"; })) return;
  await step("送ったファイルを読み出す", async () => {
    const t = await (await api(API + "/" + id + "?alt=media", token)).text();
    if (t !== await body.text()) throw new Error("中身が一致しません");
    return "一致";
  });
  await step("送ったファイルを消す", async () => { await api(API + "/" + id, token, { method: "DELETE" }); });

  log("--  送れる大きさを確かめます（4MB から順に。通ったところで止めます）");
  await step("送れる大きさ", async () => { const m = await findSendMode(token, log); return `${kb(m.size)} ずつ（${m.via}）で送ります`; });

  // 選んだフォルダのファイルを読めるか（Chrome は、選んだあとに変わったファイルを読ませない）
  if (files.length) {
    const ng = [];
    const t1 = performance.now();
    for (const f of files) {
      try { await f.slice(0, 1).arrayBuffer(); }
      catch (e) { if (ng.length < 5) ng.push(`${f.webkitRelativePath || f.name}（${e.name}）`); else ng.push(""); }
    }
    log(ng.length ? `NG  選んだファイルの読み取り：${ng.length} 件読めません。例: ${ng.filter(Boolean).join(" / ")}`
      : `OK  選んだファイルの読み取り：${files.length} 件すべて読めました（${((performance.now() - t1) / 1000).toFixed(1)} 秒）`);
  } else log("--  選んだファイルの読み取り：フォルダを選んでいないので省略");
  log("テスト終了");
}
