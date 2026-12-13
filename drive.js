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
    throw Object.assign(new Error(r.status === 401 ? "Googleの認証が切れました。もう一度押してください（済んだ分は続きから進みます）。"
      : "Google Driveとの通信に失敗しました（HTTP " + r.status + "）。"), { status: r.status });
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

async function latestManifest(token) {
  const m = (await retry(() => listFiles(token))).find(f => f.name === MANIFEST);
  if (!m) return null;
  return { id: m.id, ...(await retry(async () => (await api(API + "/" + m.id + "?alt=media", token)).json())) };
}

// ファイルを送る（マルチパート。1回の通信で送り終える。進み具合つき）
// appProperties.sig に中身の印を付けて、次回は同じものを送らずに済むようにする
function uploadBlob(token, name, blob, onProgress, sig = "") {
  const meta = { name, parents: ["appDataFolder"] };
  if (sig) meta.appProperties = { sig };
  const b = "uew" + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${b}\r\nContent-Type: application/octet-stream\r\n\r\n`, blob, `\r\n--${b}--\r\n`
  ]);
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", UPLOAD + "?uploadType=multipart&fields=id");
    x.setRequestHeader("Authorization", "Bearer " + token);
    x.setRequestHeader("Content-Type", "multipart/related; boundary=" + b);
    x.timeout = 120000; // 2分で終わらなければ切れたとみなす
    x.upload.onprogress = e => onProgress?.(Math.min(blob.size, e.loaded));
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) { resolve(JSON.parse(x.responseText).id); return; }
      if (x.status === 401) granted = null;
      let detail = ""; try { detail = JSON.parse(x.responseText).error?.message || ""; } catch {}
      reject(Object.assign(new Error(x.status === 401 ? "Googleの認証が切れました。もう一度押してください（済んだ分は続きから進みます）。"
        : `アップロードに失敗しました（HTTP ${x.status}${detail ? "：" + detail : ""}）。`), { status: x.status }));
    };
    x.onerror = () => reject(new Error("アップロードの通信ができませんでした。"));
    x.ontimeout = () => reject(new Error("アップロードが進まなくなりました。"));
    x.send(body);
  });
}

// 単語データは圧縮して送る（約7MB → 約1MB）
async function gzip(blob) {
  if (!("CompressionStream" in window)) return null;
  return new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(blob) {
  return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
}

// 通信が切れたときは少し待って何回かやり直す（認証切れはやり直さない）
async function retry(fn, onWait, tries = 5) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries || e.status === 401 || e.status === 403) throw e;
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
const PACK_BYTES = 4 * 1048576; // 1パックの大きさの目安（マルチパートで送れる 5MB 以内。通信が切れても失うのはこれだけ）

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

  // パックを組み立てる（レベル×英/日 ごとに、約8MBずつ。中身はファイルをつなげただけ。場所は manifest に書く）
  const packs = [];
  for (let lv = 1; lv <= 12; lv++) for (const kind of ["en", "ja"]) {
    const names = [...level[kind]].filter(([, l]) => l === lv).map(([n]) => n).sort();
    const src = kind === "en" ? en : ja;
    let cur = null;
    for (const n of names) {
      const f = src.get(n);
      if (!cur || (cur.size > 0 && cur.size + f.size > PACK_BYTES)) {
        cur = { level: lv, kind, size: 0, files: [], blobs: [] };
        cur.name = `${PREFIX}L${String(lv).padStart(2, "0")}-${kind}-${String(packs.filter(p => p.level === lv && p.kind === kind).length + 1).padStart(3, "0")}.bin`;
        packs.push(cur);
      }
      cur.files.push([n, cur.size, f.size]); cur.size += f.size; cur.blobs.push(f);
    }
  }
  for (const p of packs) { p.sig = await hash(p.name + "|" + p.files.map(f => f[0] + ":" + f[2]).join("|")); p.src = p.blobs; delete p.blobs; }

  // 前回までに送り終えたパック（途中で止まった回の分も含む）は送らない
  const existing = await retry(() => listFiles(token), msg => progress(msg));
  const done = new Map();
  for (const f of existing) if (f.appProperties?.sig) done.set(f.name + "#" + f.appProperties.sig + "#" + f.size, f.id);
  const todo = packs.filter(p => !(p.id = done.get(p.name + "#" + p.sig + "#" + p.size)));
  const total = todo.reduce((a, p) => a + p.size, 0);
  let sent = 0, n = 0;
  for (const p of todo) {
    n++;
    const where = `${n}/${todo.length}（レベル${p.level} ${p.kind === "en" ? "英語" : "日本語"}、${p.name}）`;
    const label = `音声をアップロード中 ${where}`;
    // 送る前にファイルを読んでおく（読めないファイルがあれば、どれかを示して止める）
    const parts = [];
    for (const f of p.src) {
      try { parts.push(await f.arrayBuffer()); }
      catch (e) {
        throw new Error(`ファイルを読めません：${f.webkitRelativePath || f.name}（${e.name}）。フォルダを選んだあとにファイルが変わったか、ドライブに問題があります。フォルダを選び直してください。`);
      }
    }
    const blob = new Blob(parts);
    if (blob.size !== p.size) throw new Error(`ファイルの大きさが変わっています（${p.name}）。フォルダを選び直してください。`);
    try {
      p.id = await retry(
        () => uploadBlob(token, p.name, blob, k => progress(`${label}  ${mb(sent + k)} / ${mb(total)}`, (sent + k) / total), p.sig),
        msg => progress(`${msg}（${where}）`));
    } catch (e) { e.message += `（${where}、${mb(blob.size)}）`; throw e; }
    sent += p.size;
  }
  progress("単語データをアップロード中…", 1);
  const rawData = new Blob([JSON.stringify(data)], { type: "application/json" });
  const zipped = await gzip(rawData);
  const dataBlob = zipped || rawData;
  const dataId = await retry(() => uploadBlob(token, PREFIX + "data.json" + (zipped ? ".gz" : ""), dataBlob), msg => progress(msg));
  const manifest = {
    version: 1, built: data.built, uploaded: new Date().toISOString(),
    words: data.words.length, sentences: data.sentences.length,
    data: { id: dataId, size: dataBlob.size, gzip: !!zipped },
    packs: packs.map(({ src, ...p }) => p)
  };
  const manifestId = await retry(() => uploadBlob(token, MANIFEST, new Blob([JSON.stringify(manifest)], { type: "application/json" })), msg => progress(msg));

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
  // 取り込み済みの記録は、今の manifest にある同じパックの分だけ残す
  const ids = new Map(m.packs.map(p => [p.name, p.id]));
  const packsDone = Object.fromEntries(Object.entries(prev?.packs || {}).filter(([name, p]) => ids.get(name) === p.id));
  const state = { built: m.built, uploaded: m.uploaded, packs: packsDone };

  progress("単語データをダウンロード中…", 0);
  let dblob = await retry(async () => (await api(API + "/" + m.data.id + "?alt=media", token)).blob(), msg => progress(msg));
  if (m.data.gzip) dblob = await gunzip(dblob);
  await cache.put(dataKey, new Response(dblob, { headers: { "Content-Type": "application/json" } }));
  state.data = m.data.id;
  localStorage.setItem(STATE_KEY, JSON.stringify(state));

  const want = m.packs.filter(p => !levels || levels.includes(p.level));
  const todo = want.filter(p => state.packs[p.name]?.id !== p.id);
  const total = todo.reduce((a, p) => a + p.size, 0);
  let got = 0;
  let n = 0;
  for (const p of todo) {
    n++;
    const buf = await retry(async () => {
      const r = await api(API + "/" + p.id + "?alt=media", token);
      const buf = new Uint8Array(p.size);
      const reader = r.body.getReader();
      let off = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (off + value.length > p.size) throw new Error("ダウンロードしたデータの大きさが合いません。");
        buf.set(value, off); off += value.length;
        progress(`音声をダウンロード中 ${n}/${todo.length}（レベル${p.level} ${p.kind === "en" ? "英語" : "日本語"}）  ${mb(got + off)} / ${mb(total)}`, (got + off) / total);
      }
      if (off !== p.size) throw new Error("ダウンロードが途中で切れました。");
      return buf;
    }, msg => progress(msg));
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

// ================= 接続テスト =================
// 認証 → 一覧 → 小さなファイルを送る → 読み出す → 消す を順に試し、どこで止まるかを1行ずつ返す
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
  if (!await step("小さなファイルを送る（マルチパート）", async () => { id = await uploadBlob(token, PREFIX + "test.txt", body); return "id " + id.slice(0, 8) + "…"; })) return;
  await step("送ったファイルを読み出す", async () => {
    const t = await (await api(API + "/" + id + "?alt=media", token)).text();
    if (t !== await body.text()) throw new Error("中身が一致しません");
    return "一致";
  });
  await step("送ったファイルを消す", async () => { await api(API + "/" + id, token, { method: "DELETE" }); });

  // 実際の音声と同じくらいの大きさ（4MB）を送れるか
  let bigId = null;
  const big = new Uint8Array(4 * 1048576); for (let i = 0; i < big.length; i += 4096) big[i] = i & 255;
  const t0 = performance.now();
  if (await step("4MB のファイルを送る", async () => {
    bigId = await uploadBlob(token, PREFIX + "test4mb.bin", new Blob([big]), null);
    return `${((performance.now() - t0) / 1000).toFixed(1)} 秒`;
  })) await step("4MB のファイルを消す", async () => { await api(API + "/" + bigId, token, { method: "DELETE" }); });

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
