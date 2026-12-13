// Google Drive 連携
// 書籍データは個人の Google Drive の「アプリ専用領域」（appDataFolder。Drive の一覧には出ない）にだけ置く。
//   PC:     dist フォルダと Sounds フォルダを選ぶ → レベル×英/日 ごとに1つのパックにまとめてアップロード
//   iPhone: パックをダウンロード → 1ファイルずつに分けて端末（Cache Storage）に保存 → オフラインで再生
"use strict";

import { STORE, dataKey, audioKey } from "./data.js";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const PREFIX = "uew-";
const MANIFEST = PREFIX + "manifest.json";
const STATE_KEY = "uew-book-state";
export const CLIENT_KEY = "uew-drive-client";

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

async function api(url, token, options = {}) {
  const r = await fetch(url, { ...options, cache: "no-store", headers: { ...options.headers, Authorization: "Bearer " + token } });
  if (!r.ok) {
    if (r.status === 401) granted = null;
    throw new Error(r.status === 401 ? "Googleの認証が切れました。もう一度押してください（済んだ分は続きから進みます）。"
      : "Google Driveとの通信に失敗しました（HTTP " + r.status + "）。");
  }
  return r;
}

async function listFiles(token) {
  const files = [];
  let pageToken = "";
  do {
    const p = new URLSearchParams({ spaces: "appDataFolder", q: `name contains '${PREFIX}' and trashed = false`,
      fields: "nextPageToken,files(id,name,size,createdTime)", pageSize: "1000", orderBy: "createdTime desc" });
    if (pageToken) p.set("pageToken", pageToken);
    const j = await (await api(API + "?" + p, token)).json();
    files.push(...j.files); pageToken = j.nextPageToken || "";
  } while (pageToken);
  return files;
}

async function latestManifest(token) {
  const m = (await listFiles(token)).find(f => f.name === MANIFEST);
  if (!m) return null;
  return { id: m.id, ...(await (await api(API + "/" + m.id + "?alt=media", token)).json()) };
}

// 大きなファイルを再開可能アップロードで送る（進み具合つき）
async function uploadBlob(token, name, blob, onProgress) {
  const r = await api(UPLOAD + "?uploadType=resumable&fields=id", token, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": String(blob.size) },
    body: JSON.stringify({ name, parents: ["appDataFolder"] })
  });
  const location = r.headers.get("Location");
  if (!location) throw new Error("アップロードを始められませんでした。");
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", location);
    x.upload.onprogress = e => onProgress?.(e.loaded);
    x.onload = () => x.status >= 200 && x.status < 300 ? resolve(JSON.parse(x.responseText).id) : reject(new Error("アップロードに失敗しました（HTTP " + x.status + "）。"));
    x.onerror = () => reject(new Error("アップロード中に通信が切れました。"));
    x.send(blob);
  });
}

const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + "MB";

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

  // パックを組み立てる（中身はファイルをつなげただけ。場所は manifest に書く）
  const packs = [];
  for (let lv = 1; lv <= 12; lv++) for (const kind of ["en", "ja"]) {
    const names = [...level[kind]].filter(([, l]) => l === lv).map(([n]) => n).sort();
    if (!names.length) continue;
    const src = kind === "en" ? en : ja;
    let off = 0; const files = [], blobs = [];
    for (const n of names) { const f = src.get(n); files.push([n, off, f.size]); off += f.size; blobs.push(f); }
    const name = `${PREFIX}L${String(lv).padStart(2, "0")}-${kind}.bin`;
    packs.push({ name, level: lv, kind, size: off, files, sig: files.map(f => f[0] + ":" + f[2]).join("|"), blob: new Blob(blobs) });
  }

  const old = await latestManifest(token);
  const oldBySig = new Map((old?.packs || []).map(p => [p.name + "#" + p.sig, p.id]));
  const total = packs.reduce((a, p) => a + (oldBySig.has(p.name + "#" + p.sig) ? 0 : p.size), 0);
  let sent = 0;
  for (const p of packs) {
    const reuse = oldBySig.get(p.name + "#" + p.sig);
    if (reuse) { p.id = reuse; continue; } // 中身が同じパックは送り直さない
    p.id = await uploadBlob(token, p.name, p.blob, n => progress(`音声をアップロード中 ${p.name}  ${mb(sent + n)} / ${mb(total)}`, (sent + n) / total));
    sent += p.size;
  }
  progress("単語データをアップロード中…", 1);
  const dataBlob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const dataId = await uploadBlob(token, PREFIX + "data.json", dataBlob);
  const manifest = {
    version: 1, built: data.built, uploaded: new Date().toISOString(),
    words: data.words.length, sentences: data.sentences.length,
    data: { id: dataId, size: dataBlob.size },
    packs: packs.map(({ blob, ...p }) => p)
  };
  const manifestId = await uploadBlob(token, MANIFEST, new Blob([JSON.stringify(manifest)], { type: "application/json" }));

  // 使わなくなった古いファイルを消す
  const keep = new Set([manifestId, dataId, ...packs.map(p => p.id)]);
  for (const f of await listFiles(token)) if (!keep.has(f.id)) { try { await api(API + "/" + f.id, token, { method: "DELETE" }); } catch {} }
  const totalSize = packs.reduce((a, p) => a + p.size, 0) + dataBlob.size;
  return `Google Drive に保存しました（単語 ${manifest.words}・例文 ${manifest.sentences}・音声 ${packs.length} パック、計 ${mb(totalSize)}。今回送ったのは ${mb(sent)}）。`;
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
  const prev = deviceState();
  const state = { built: m.built, uploaded: m.uploaded, packs: prev?.uploaded === m.uploaded ? (prev.packs || {}) : (prev?.packs || {}) };

  progress("単語データをダウンロード中…", 0);
  const dr = await api(API + "/" + m.data.id + "?alt=media", token);
  await cache.put(dataKey, new Response(await dr.blob(), { headers: { "Content-Type": "application/json" } }));
  state.data = m.data.id;
  localStorage.setItem(STATE_KEY, JSON.stringify(state));

  const want = m.packs.filter(p => !levels || levels.includes(p.level));
  const todo = want.filter(p => state.packs[p.name]?.id !== p.id);
  const total = todo.reduce((a, p) => a + p.size, 0);
  let got = 0;
  for (const p of todo) {
    const r = await api(API + "/" + p.id + "?alt=media", token);
    const buf = new Uint8Array(p.size);
    const reader = r.body.getReader();
    let off = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf.set(value, off); off += value.length;
      progress(`音声をダウンロード中 レベル${p.level}（${p.kind === "en" ? "英語" : "日本語"}）  ${mb(got + off)} / ${mb(total)}`, (got + off) / total);
    }
    if (off !== p.size) throw new Error("ダウンロードが途中で切れました。もう一度押すと続きから進みます。");
    const type = p.kind === "en" ? "audio/mpeg" : "audio/mp4";
    for (const [name, o, size] of p.files) {
      await cache.put(audioKey(name, p.kind), new Response(new Blob([buf.subarray(o, o + size)], { type }), { headers: { "Content-Type": type } }));
    }
    got += p.size;
    state.packs[p.name] = { id: p.id, level: p.level, kind: p.kind, size: p.size };
    localStorage.setItem(STATE_KEY, JSON.stringify(state)); // 1パックごとに記録（途中で止まっても続きから）
  }
  const have = Object.values(state.packs).reduce((a, p) => a + p.size, 0);
  return todo.length ? `取り込みました（音声 ${mb(got)}。この端末の音声は計 ${mb(have)}）。` : "この端末は最新です。";
}

export async function clearDevice() {
  await caches.delete(STORE);
  localStorage.removeItem(STATE_KEY);
}
