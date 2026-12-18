// Google Drive 連携
// 書籍データは個人の Google Drive の「アプリ専用領域」（appDataFolder。Drive の一覧には出ない）にだけ置く。
//   PC:     dist フォルダと Sounds フォルダを選ぶ → レベル×英/日 ごとにファイルをつなげ、「送れる大きさ」に切ってアップロード
//   iPhone: 切ったものをダウンロードしてつなぎ直し → 1ファイルずつに分けて端末（Cache Storage）に保存 → オフラインで再生
// 回線によっては大きな送信だけが途中で切られるため、送る前に通る大きさ（4MB〜256KB）を確かめてから送る。
"use strict";

import { STORE, dataKey, audioKey } from "./data.js";
import { BOOK, SET, quiz, isQuiz, material, DATASETS, DATASET_NAME, guessSet, lvOf, lvName, readQuestions, quizAudio, quizAudioNo, readMaterial, pageLevel, pageLevelName, pagesOfPart, partOfLevel } from "./book.js";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
// 本ごとに、Drive のファイル名の頭と、この端末での記録の置き場所を分ける
// （保存のときの片付けは PREFIX で始まるファイルだけが対象。学習の記録のファイル名は PREFIX で始めない）
const PREFIX = material ? material.drive : quiz ? quiz.drive : "uew-";
const MANIFEST = PREFIX + "manifest.json";   // 小さな目印ファイル（本体の manifest の場所だけを書く）
const STATE_KEY = SET + "-book-state";
const DATA_NAME = material ? "文章のデータ" : isQuiz ? "問題データ" : "単語データ";
const MEDIA = material ? (material.parts.some(p => p.ext) ? "原本の画像と音声" : "原本の画像") : "音声";      // 文章のほかに取り込むもの
const KINDS = material ? ["page"] : ["en", "ja"];
const TYPE = { en: "audio/mpeg", ja: "audio/mp4", page: "image/jpeg" };
const typeOf = (kind, name) => kind === "page" && /\.mp3$/i.test(name) ? "audio/mpeg" : TYPE[kind]; // 教科書・鬼シリーズの組には、本の音声（mp3）も入る
const levelList = level => [...new Set(KINDS.flatMap(k => [...level[k].values()]))].sort((a, b) => a - b);
const packName = p => material ? pageLevelName(p.level) : isQuiz ? lvName(p.level) : `${lvName(p.level)} ${p.kind === "en" ? "英語" : "日本語"}`;
const countsOf = d => SET === "forest" ? { chapters: d.chapters.length } : SET === "taizen" ? { lessons: d.parts.flatMap(p => p.chapters.flatMap(c => c.sections.flatMap(s => s.items))).length } : material ? { lessons: material.books.reduce((n, b) => n + (d[b]?.lessons?.length || 0), 0) } : isQuiz ? { questions: d.questions.length } : { words: d.words.length, sentences: d.sentences.length };
const summaryOf = d => Object.entries(countsOf(d)).map(([k, n]) => `${{ chapters: "テーマ", lessons: "項目", questions: "問題", words: "単語", sentences: "例文" }[k]} ${n}`).join("・");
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
    files.push(...j.files.filter(f => f.name.startsWith(PREFIX))); pageToken = j.nextPageToken || "";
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

// 切れ端をダウンロードしてつなぐ。1つずつだと1回ごとの待ち時間がかさむので、同時に GET_PARALLEL 本ずつ受け取る
const GET_PARALLEL = 6;
async function getPieces(token, pieces, onBytes = null) {
  const starts = []; let total = 0;
  for (const [, size] of pieces) { starts.push(total); total += size; }
  const buf = new Uint8Array(total);
  const got = new Array(pieces.length).fill(0);
  let sum = 0, next = 0, stop = null;
  async function one(i) {
    const [id, size] = pieces[i], start = starts[i];
    await retry(async () => {
      sum -= got[i]; got[i] = 0;
      const r = await api(API + "/" + id + "?alt=media", token);
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (got[i] + value.length > size) throw new Error("ダウンロードしたデータの大きさが合いません。");
        buf.set(value, start + got[i]); got[i] += value.length; sum += value.length;
        onBytes?.(sum);
      }
      if (got[i] !== size) throw new Error("ダウンロードが途中で切れました。");
    }, msg => onBytes?.(sum, msg));
  }
  async function worker() {
    while (next < pieces.length && !stop) { const i = next++; try { await one(i); } catch (e) { stop ||= e; } }
  }
  await Promise.all(Array.from({ length: Math.min(GET_PARALLEL, pieces.length) }, worker));
  if (stop) throw stop;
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
  const { data, src: sources, level } = await readBook([...distFiles, ...soundFiles], null, true);

  // 送り方の候補（大きい順。同じ大きさなら xhr → fetch）。拒まれたら待たずに次の候補へ下げる
  const MODES = SIZES.flatMap(size => [{ size, via: "xhr" }, { size, via: "fetch" }]);
  progress("送れる大きさを確かめています…");
  let saved = null; try { saved = JSON.parse(localStorage.getItem(MODE_KEY) || "null"); } catch {}
  let mode = await findSendMode(token, null); // 毎回 4MB から確かめる（前に下がった大きさのままにしない）
  let mi = Math.max(0, MODES.findIndex(m => m.size === mode.size && m.via === mode.via));

  // 1つ送る。通信を拒まれたら、小さい大きさ・別の送り方に切り替えてすぐ送り直す（待たない）。
  // いちばん小さい送り方でもだめなとき、Google 側の一時的なエラー（HTTP 5xx など）のときだけ、待ってやり直す
  // 同時に何本も送るので、切り替えは「いま使っている送り方で失敗したとき」だけ1段下げる（重ねて下げすぎない）
  let stopAll = null; // 1本が止まったら、ほかの本も新しく送り始めない
  const top = mi;     // 試し送りで通った送り方（これより上には上げない）
  let fails = 0, oks = 0, upAfter = 20, raised = false;
  async function sendPiece(makeBlob, makeName, makeSig, onProgress, note) {
    for (let waits = 0; ;) {
      if (stopAll) throw stopAll;
      const myMi = mi;
      const m = MODES[myMi];
      const { blob, size } = await makeBlob(m.size);
      try {
        const id = await send(token, makeName(size), blob, { sig: await makeSig(size), via: m.via, onProgress });
        if (mi === myMi) {
          fails = 0; raised = false;
          // 小さい送り方で順調に続いたら、1段上げて試す（たまたまの切断で下がったままにしない）
          if (++oks >= upAfter && mi > top) { oks = 0; raised = true; mi--; mode = MODES[mi]; note?.(`順調なので ${kb(mode.size)}（${mode.via}）に戻して試します`); }
        }
        return { id, size };
      } catch (e) {
        const rate = e.status === 429 || (e.status === 403 && /rate limit/i.test(e.message));
        if ((e.status === 401 || e.status === 403) && !rate) throw e;
        if (!e.status) {
          // 1回切れただけでは下げない（たまたまの切断のことが多い）。同じ送り方で続けて3回切れたら1段下げる
          if (mi === myMi) {
            fails++; oks = 0;
            if (fails >= 3 && myMi < MODES.length - 1) {
              if (raised) upAfter *= 2; // 上げてすぐだめだったなら、次に上げるまでの間を長くする
              raised = false; fails = 0; mi++; mode = MODES[mi];
              note?.(`${kb(m.size)}（${m.via}）が続けて切れたので、${kb(mode.size)}（${mode.via}）に切り替えます`);
              continue;
            }
          }
          if (fails < 3) { await new Promise(r => setTimeout(r, 1000)); continue; } // すぐ（1秒後）同じ送り方でやり直す
        }
        if (rate) e.message = "Google への送信が多すぎたので、少し待ちます。";
        if (++waits > 4) { localStorage.removeItem(MODE_KEY); throw e; }
        const sec = [3, 8, 15, 30][waits - 1];
        note?.(`${e.message} ${sec}秒後にやり直します（${waits}/4）…`);
        await new Promise(r => setTimeout(r, sec * 1000));
      }
    }
  }
  // 小さなファイル（単語データ・manifest）を、送れる大きさに切って送る。返り値: [[id, size], ...]
  async function putSmall(name, blob) {
    const pieces = [];
    for (let off = 0, i = 1; off < blob.size; i++) {
      const r = await sendPiece(async s => { const size = Math.min(s, blob.size - off); return { blob: blob.slice(off, off + size), size }; },
        () => `${name}.${String(i).padStart(3, "0")}`, async () => "", null, msg => progress(msg));
      pieces.push([r.id, r.size]); off += r.size;
    }
    return pieces;
  }

  // レベル×英/日 ごとに、ファイルをつなげたもの（グループ）を作り、送れる大きさごとに切って送る
  const groups = [];
  for (const lv of levelList(level)) for (const kind of KINDS) {
    const names = [...level[kind]].filter(([, l]) => l === lv).map(([n]) => n).sort();
    if (!names.length) continue;
    const src = sources[kind];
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

  // グループの off から size バイトを読む（読めなければ、どのファイルかを示して止める）
  async function readRange(g, off, size) {
    const parts = [];
    for (let k = 0; k < g.files.length; k++) {
      const [fname, fo, fs] = g.files[k];
      const a = Math.max(off, fo), b = Math.min(off + size, fo + fs);
      if (a >= b) continue;
      const f = g.src[k];
      try { parts.push(await f.slice(a - fo, b - fo).arrayBuffer()); }
      catch (e) { throw new Error(`ファイルを読めません：${f.webkitRelativePath || fname}（${e.name}）。フォルダを選び直してください。`); }
    }
    const blob = new Blob(parts);
    if (blob.size !== size) throw new Error(`ファイルの大きさが変わっています（${g.name}）。フォルダを選び直してください。`);
    return blob;
  }

  // 切れ端の印は「グループ・位置・大きさ」で決める。どの大きさで送った切れ端も、次回そのまま使える
  const pieceSig = (g, off, size) => hash(`${g.gsig}|@${off}|${size}`);
  const total = groups.reduce((a, g) => a + g.size, 0);
  let doneBytes = 0, sent = 0;
  const inflight = new Map(); // 送っている途中の分（進み具合の表示用）
  const show = what => {
    const now = doneBytes + [...inflight.values()].reduce((a, b) => a + b, 0);
    progress(`${MEDIA}をアップロード中 ${mb(now)} / ${mb(total)}（${what}、${kb(mode.size)} ずつ・同時に${PARALLEL}本）`, now / total);
  };

  // グループの [from, to) を送る。返り値: [[id, size], ...]（並び順どおり）
  async function sendRange(g, from, to) {
    const what = packName(g);
    const out = [];
    for (let off = from; off < to;) {
      const rem = to - off;
      // すでに送ってある切れ端を探す（前の版の印「グループ|大きさ|番号」も見る）
      let found = null;
      for (const s of SIZES) {
        const sz = Math.min(s, g.size - off);
        if (sz > rem) continue;
        const id = done.get(await pieceSig(g, off, sz) + "#" + sz)
          || (off % s === 0 ? done.get(await hash(`${g.gsig}|${s}|${off / s + 1}`) + "#" + sz) : null);
        if (id) { found = [id, sz]; break; }
      }
      if (found) { out.push(found); off += found[1]; doneBytes += found[1]; continue; }
      const at = off, key = {};
      const r = await sendPiece(
        async s => { const size = Math.min(s, rem); return { blob: await readRange(g, at, size), size }; },
        size => `${PREFIX}${g.name}-${String(at).padStart(9, "0")}-${size / 1024}k.bin`,
        size => pieceSig(g, at, size),
        k => { inflight.set(key, k); show(what); },
        msg => progress(`${msg}（${what}）`));
      inflight.delete(key);
      out.push([r.id, r.size]); off += r.size; doneBytes += r.size; sent += r.size;
      show(what);
    }
    return out;
  }

  // 送れる大きさ（調べたときの値）ごとに区切り、同時に PARALLEL 本ずつ送る。
  // 途中で大きさが下がったら、その区切りの中をさらに小さく切って送る
  const PARALLEL = 4;
  const unit = mode.size;
  const jobs = [];
  for (const g of groups) { g.parts = []; for (let off = 0; off < g.size; off += unit) jobs.push({ g, from: off, to: Math.min(g.size, off + unit), k: g.parts.length, _: g.parts.push(null) }); }
  let next = 0;
  async function worker() {
    while (next < jobs.length && !stopAll) {
      const j = jobs[next++];
      try { j.g.parts[j.k] = await sendRange(j.g, j.from, j.to); }
      catch (e) { stopAll ||= e; }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (stopAll) { const e = stopAll; if (!/送信中|フォルダ/.test(e.message)) e.message += `（${kb(mode.size)} ずつ送信中。もう一度押すと続きから進みます）`; throw e; }
  for (const g of groups) g.pieces = g.parts.flat();

  progress(`${DATA_NAME}をアップロード中…`, 1);
  const rawData = new Blob([JSON.stringify(data)], { type: "application/json" });
  const zipped = await gzip(rawData);
  const dataBlob = zipped || rawData;
  const dataPieces = await putSmall(PREFIX + "data", dataBlob);

  const packs = [];
  for (const g of groups) packs.push({ name: g.name, level: g.level, kind: g.kind, size: g.size, files: g.files,
    pieces: g.pieces, sig: await hash(g.pieces.map(p => p[0]).join(",")) });
  const manifest = {
    version: 2, built: data.built, uploaded: new Date().toISOString(),
    ...countsOf(data),
    data: { pieces: dataPieces, size: dataBlob.size, gzip: !!zipped },
    packs
  };
  // manifest 本体は大きいので圧縮して切り、目印ファイルにはその場所だけを書く
  const mz = await gzip(new Blob([JSON.stringify(manifest)]));
  const mPieces = await putSmall(PREFIX + "manifest-body", mz);
  const pointer = new Blob([JSON.stringify({ pointer: true, pieces: mPieces, uploaded: manifest.uploaded })]);
  const pointerId = (await sendPiece(async () => ({ blob: pointer, size: pointer.size }), () => MANIFEST, async () => "", null, msg => progress(msg))).id;

  // 使わなくなった古いファイルを消す
  progress("古いファイルを片付けています…", 1);
  const keep = new Set([pointerId, ...mPieces.map(p => p[0]), ...dataPieces.map(p => p[0]), ...groups.flatMap(g => g.pieces.map(p => p[0]))]);
  for (const f of await listFiles(token)) if (!keep.has(f.id)) await remove(token, f.id);
  const totalSize = groups.reduce((a, g) => a + g.size, 0) + dataBlob.size;
  return `Google Drive に保存しました（${summaryOf(data)}・${MEDIA} 計 ${mb(totalSize)}、${kb(mode.size)} ずつ。今回送ったのは ${mb(sent)}）。`;
}

// ================= Drive → 端末 =================
export function deviceState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch { return null; }
}

// 「取り込み済み」の印と実物が合っているか確かめる。ブラウザーが端末のデータを消していたら印も消す（残すと、取り込み直しで飛ばしてしまう）
export async function checkDevice() {
  const st = deviceState(); if (!st) return;
  let names;
  try {
    const cache = await caches.open(STORE);
    if (!await cache.match(dataKey)) { localStorage.removeItem(STATE_KEY); return; }
    names = new Set((await cache.keys()).map(r => r.url));
  } catch { return; } // 確かめられないときは、印をそのままにする
  // まとまりごとの枚数・本数が足りなければ、そのまとまりは取り込み直す
  const prefix = kind => audioKey("", kind), count = {};
  for (const k of KINDS) count[k] = [...names].filter(u => u.startsWith(prefix(k))).length;
  let dropped = false;
  if (material) for (const [name, p] of Object.entries(st.packs)) if (!pagesOfLevel(p.level).every(f => names.has(audioKey(f, "page")))) { delete st.packs[name]; dropped = true; }
  if (!material) for (const k of KINDS) if (!count[k] && Object.values(st.packs).some(p => p.kind === k)) { for (const [name, p] of Object.entries(st.packs)) if (p.kind === k) delete st.packs[name]; dropped = true; }
  if (dropped) localStorage.setItem(STATE_KEY, JSON.stringify(st));
}
const pagesOfLevel = lv => pagesOfPart(partOfLevel(lv)).filter(f => pageLevel(f) === lv);

// levels: 取り込むレベル（例: [1,2,3]。省略で全部）
export async function downloadToDevice(token, progress, levels = null) {
  const m = await latestManifest(token);
  if (!m) throw new Error("Google Drive にデータがありません。先に PC からアップロードしてください。");
  if (navigator.storage?.persist) { try { await navigator.storage.persist(); } catch {} }
  const cache = await caches.open(STORE);
  // 以前の形式（1パック＝1ファイル）も読めるようにそろえる
  for (const p of m.packs) { p.pieces ||= [[p.id, p.size]]; p.sig ||= p.id; }
  await checkDevice();
  const prev = deviceState();
  // 取り込み済みの記録は、今の manifest にある同じ中身（sig）の分だけ残す
  const sigs = new Map(m.packs.map(p => [p.name, p.sig]));
  const packsDone = Object.fromEntries(Object.entries(prev?.packs || {}).filter(([name, p]) => sigs.get(name) === p.sig));
  const state = { built: m.built, uploaded: m.uploaded, packs: packsDone };

  progress(`${DATA_NAME}をダウンロード中…`, 0);
  const dpieces = m.data.pieces || [[m.data.id, m.data.size]];
  let dblob = new Blob([await getPieces(token, dpieces)]);
  if (m.data.gzip) dblob = await gunzip(dblob);
  if (material) readMaterial(JSON.parse(await dblob.text())); // 形を確かめてから入れ替える
  await cache.put(dataKey, new Response(dblob, { headers: { "Content-Type": "application/json" } }));
  localStorage.setItem(STATE_KEY, JSON.stringify(state));

  const want = m.packs.filter(p => !levels || levels.includes(p.level));
  const todo = want.filter(p => state.packs[p.name]?.sig !== p.sig);
  const total = todo.reduce((a, p) => a + p.size, 0);
  await checkRoom(total);
  let got = 0, n = 0;
  for (const p of todo) {
    n++;
    const label = `${MEDIA}をダウンロード中 ${n}/${todo.length}（${packName(p)}）`;
    const buf = await getPieces(token, p.pieces, (off, msg) => progress(msg ? `${msg}（${label}）` : `${label}  ${mb(got + off)} / ${mb(total)}`, (got + off) / total));
    for (const [name, o, size] of p.files) {
      await cache.put(audioKey(name, p.kind), new Response(new Blob([buf.subarray(o, o + size)], { type: typeOf(p.kind, name) }), { headers: { "Content-Type": typeOf(p.kind, name) } }));
    }
    got += p.size;
    state.packs[p.name] = { sig: p.sig, level: p.level, kind: p.kind, size: p.size, n: p.files.length };
    localStorage.setItem(STATE_KEY, JSON.stringify(state)); // 1グループごとに記録（途中で止まっても続きから）
  }
  const have = Object.values(state.packs).reduce((a, p) => a + p.size, 0);
  return todo.length ? `取り込みました（${MEDIA} ${mb(got)}。この端末の${MEDIA}は計 ${mb(have)}）。` : "この端末は最新です。";
}

// 空きが足りないと分かっているときは、途中で止まる前に知らせる
async function checkRoom(need) {
  let e = null; try { e = await navigator.storage.estimate(); } catch {}
  if (e?.quota && need > e.quota - e.usage) throw new Error(`この端末の空きが足りません（必要 ${mb(need)}、使える残り ${mb(Math.max(0, e.quota - e.usage))}）。ほかの本のデータを消すか、取り込む範囲を減らしてください。`);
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

// ================= 学習の記録の同期 =================
// Drive のアプリ専用領域の記録ファイル（gzip の JSON）を読み、この端末の記録とまとめて書き戻す。
// 名前に "uew-" を含めない（書籍データの保存のときの片付けで消されないように）
const RECORD = quiz ? quiz.record : "";
const PROGRESS_FILE = RECORD + "progress-v1.json.gz";
export const hasToken = clientId => !!(granted?.clientId === clientId && Date.now() < granted.expires);

export const syncProgress = (token, local, merge) => syncFile(token, PROGRESS_FILE, local, merge);
// 解説はレベルごとのファイルに分ける（1つが大きくなりすぎて送れなくならないように）
export async function syncExplain(token, local, merge) {
  let all = {};
  for (let lv = 1; lv <= 12; lv++) {
    const part = Object.fromEntries(Object.entries(local).filter(([, x]) => x.lv === lv));
    all = { ...all, ...await syncFile(token, `${RECORD}explain-L${String(lv).padStart(2, "0")}.json.gz`, part, merge) };
  }
  return all;
}

// 教科書・鬼シリーズの記録と、記憶したフレーズ（全部の本で1つのファイル）
export const syncBooksFile = (token, local, merge) => syncFile(token, "books-record-v1.json.gz", local, merge);

// 記録ファイルを読み、手元とまとめて書き戻す（無ければ作る）
async function syncFile(token, FILE, local, merge) {
  const q = new URLSearchParams({ spaces: "appDataFolder", q: `name = '${FILE}' and trashed = false`, fields: "files(id,modifiedTime)", orderBy: "modifiedTime desc" });
  const found = (await retry(async () => (await api(API + "?" + q, token)).json())).files;
  let remote = {};
  if (found.length) {
    const blob = await retry(async () => (await api(API + "/" + found[0].id + "?alt=media", token)).blob());
    try { remote = JSON.parse(await (await gunzip(blob)).text()); } catch { remote = {}; }
  }
  const merged = merge(remote, local);
  if (JSON.stringify(merged) === JSON.stringify(remote)) return merged; // 変わりがなければ書かない（無い・空なら作らない）
  const body = await gzip(new Blob([JSON.stringify(merged)]));
  if (found.length) {
    await retry(async () => api(UPLOAD + "/" + found[0].id + "?uploadType=media", token, { method: "PATCH", headers: { "Content-Type": "application/gzip" }, body }));
    for (const f of found.slice(1)) await remove(token, f.id); // 2台が同時に初めて作ったときの重複を片付ける
  } else {
    await retry(() => send(token, FILE, body, { via: "fetch" }));
  }
  return merged;
}

// ================= フォルダ（ファイル）→ 端末（Google を使わない） =================
// files: 選んだファイルを全部まとめたもの（dist の data.json と ja の .m4a、Sounds の .mp3）。
// 置き方は Google Drive から取り込んだときと同じ（Cache Storage）。levels: 取り込むレベル（省略で全部）
export function classifyFiles(files) {
  if (material) { // 文章は決まった名前、画像は「id-ページ.jpg」だけを受け取る
    const page = new Map();
    for (const f of files) { const n = f.name.toLowerCase(); if (pageLevel(n) != null) page.set(n, f); }
    return { data: files.find(f => f.name.toLowerCase() === material.file), page };
  }
  const data = isQuiz ? files.find(f => /^questions.*\.json$/i.test(f.name)) || files.find(f => /question.*\.json$/i.test(f.name))
    : files.find(f => f.name === "data.json" && !/(^|\/)ja\//.test(f.webkitRelativePath || ""));
  const en = new Map(), ja = new Map();
  for (const f of files) { if (/\.mp3$/i.test(f.name)) en.set(f.name, f); else if (/\.m4a$/i.test(f.name)) ja.set(f.name, f); }
  return { data, en, ja };
}
// 違う本のデータを選んでいないか。違えば、その本の名前を返す
export function wrongBook(files) {
  if (classifyFiles(files).data) return null;
  const g = guessSet(files); return g && g !== SET ? DATASETS[g] : null;
}
const readJson = async f => { try { return JSON.parse(await f.text()); } catch { throw new Error(`${f.name} を読めません（途中で切れているか、別のファイルです）。選び直してください。`); } };
// 教科書・鬼シリーズ。all: 原本が全部そろっていなければ止める（Drive への保存）。
// 端末への取り込みでは、画像なし＝文章だけの入れ替え。1冊でも選んだら、その冊は全ページそろっていること
async function readMaterialFiles(dataFile, page, levels, all) {
  const data = readMaterial(await readJson(dataFile)), level = { page: new Map() };
  for (const p of material.parts) {
    const names = pagesOfPart(p), want = !levels || levels.includes(pageLevel(names[0]));
    if (!want || (!all && !names.some(n => page.has(n)))) continue;
    const missing = names.filter(n => !page.get(n)?.size); // 0バイト（まだ端末に落ちていない iCloud のファイルなど）も足りないものとして扱う
    if (missing.length) throw new Error(`「${p.name}」の原本の画像が ${missing.length} 枚足りません（例: ${missing.slice(0, 3).join(", ")}）。${material.folder} フォルダの中を全部選んでください。`);
    for (const n of names) level.page.set(n, pageLevel(n));
  }
  return { data, src: { page }, level };
}
// 選んだファイル → データと音声・画像（Drive への保存・フォルダからの取り込みで共通）。足りないものがあれば止める
async function readBook(files, levels = null, all = false) {
  const wrong = wrongBook(files);
  if (wrong) throw new Error(`選んだのは「${wrong}」のデータのようです。いま取り込もうとしているのは「${DATASET_NAME}」です。上の「どの本のデータを取り込むか」で選び直すか、フォルダを選び直してください。`);
  const { data: dataFile, en, ja, page } = classifyFiles(files);
  if (material) {
    if (!dataFile) throw new Error(`${material.file} がありません。${material.folder} フォルダを選んでください。`);
    return readMaterialFiles(dataFile, page, levels, all);
  }
  if (!dataFile) throw new Error(isQuiz ? `${quiz.file} がありません。問題データを選んでください。` : "data.json がありません。dist フォルダ（またはその中の data.json）を選んでください。");
  // ファイル → レベル（最初に出てきた単語・例文のレベル）
  const level = { en: new Map(), ja: new Map() };
  if (isQuiz) {
    const data = readQuestions(await readJson(dataFile), new Date(dataFile.lastModified).toISOString());
    for (const n of [...en.keys()]) { const no = quizAudioNo(n); if (no != null) level.en.set(n, lvOf(no)); else en.delete(n); } // 本の音声以外は入れない
    const missing = en.size ? data.questions.map(q => quizAudio(q.bookNo)).filter(n => !en.has(n)) : []; // 音声なし＝問題データだけの入れ替え
    if (missing.length) throw new Error(`選んだ中に無い音声が ${missing.length} 件あります（例: ${missing.slice(0, 3).join(", ")}）。Sounds フォルダを選び直してください。`);
    return { data, src: { en, ja }, level };
  }
  const data = await readJson(dataFile);
  if (!Array.isArray(data?.words) || !Array.isArray(data?.sentences)) throw new Error("data.json の中身が「究極の英単語」のものではありません。dist フォルダを選び直してください。");
  delete data.audioPaths; // PC の中の場所は不要
  const note = (kind, a, lv) => { if (a?.file && !level[kind].has(a.file)) level[kind].set(a.file, lv); };
  for (const w of data.words) { note("en", w.audio, w.level); note("ja", w.jaAudio, w.level); note("ja", w.jaAudioAll, w.level); }
  for (const s of data.sentences) { const lv = lvOf(s.from); note("en", s.audio, lv); note("ja", s.jaAudio, lv); }
  const missing = [], want = lv => !levels || levels.includes(lv);
  for (const [kind, map] of [["en", en], ["ja", ja]]) for (const [f, lv] of level[kind]) if (want(lv) && !map.has(f)) missing.push(f);
  if (missing.length) throw new Error(`選んだ中に無い音声が ${missing.length} 件あります（例: ${missing.slice(0, 3).join(", ")}）。dist の ja と Sounds の音声も選んでください。`);
  return { data, src: { en, ja }, level };
}
export async function importFromFiles(files, progress, levels = null) {
  const { data, src: sources, level } = await readBook(files, levels);
  const want = lv => !levels || levels.includes(lv);
  await checkRoom(KINDS.flatMap(k => [...level[k]].filter(([, l]) => want(l)).map(([n]) => sources[k].get(n)?.size || 0)).reduce((a, n) => a + n, 0));

  if (navigator.storage?.persist) { try { await navigator.storage.persist(); } catch {} }
  const cache = await caches.open(STORE);
  progress(`${DATA_NAME}を取り込んでいます…`, 0);
  await cache.put(dataKey, new Response(new Blob([JSON.stringify(data)], { type: "application/json" }), { headers: { "Content-Type": "application/json" } }));
  await checkDevice();
  const prev = deviceState();
  const state = { built: data.built, uploaded: "フォルダから " + new Date().toLocaleString("ja-JP"), packs: { ...(prev?.packs || {}) } };
  localStorage.setItem(STATE_KEY, JSON.stringify(state));

  // レベル×英/日 ごとに取り込み、1つ終わるごとに記録（途中で止まっても、終わった分は使える）
  const groups = [];
  for (const lv of levelList(level)) if (want(lv)) for (const kind of KINDS) {
    const names = [...level[kind]].filter(([, l]) => l === lv).map(([n]) => n).sort();
    if (names.length) groups.push({ lv, kind, names, size: names.reduce((a, n) => a + sources[kind].get(n).size, 0) });
  }
  const total = groups.reduce((a, g) => a + g.size, 0);
  let got = 0;
  for (const [k, g] of groups.entries()) {
    const src = sources[g.kind];
    const label = `${MEDIA}を取り込んでいます ${k + 1}/${groups.length}（${packName({ level: g.lv, kind: g.kind })}）`;
    for (const n of g.names) {
      const f = src.get(n);
      try { await cache.put(audioKey(n, g.kind), new Response(f, { headers: { "Content-Type": typeOf(g.kind, n) } })); }
      catch (e) { if (e.name === "QuotaExceededError") throw new Error("この端末の空きが足りなくなりました。済んだ分は使えます。空きを作ってから、もう一度取り込んでください。"); throw new Error(`ファイルを読めません：${f.webkitRelativePath || n}（${e.name}）。選び直してください。`); }
      got += f.size; progress(`${label}  ${mb(got)} / ${mb(total)}`, got / total);
    }
    const name = `L${String(g.lv).padStart(2, "0")}-${g.kind}`;
    state.packs[name] = { sig: "local:" + await hash(g.names.join("|")), level: g.lv, kind: g.kind, size: g.size, n: g.names.length };
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }
  const have = Object.values(state.packs).reduce((a, p) => a + p.size, 0);
  if (material && !groups.length) return `文章を取り込みました（${summaryOf(data)}）。原本の画像は${have ? "前のままです" : "入れていません"}。`;
  return `取り込みました（${summaryOf(data)}・${MEDIA} ${mb(got)}。この端末の${MEDIA}は計 ${mb(have)}）。`;
}

// ---- Google Drive にデータ（PC から保存したもの）があるか。覚えておき、②の「取り込む」を押せるかに使う ----
const REMOTE_KEY = SET + "-drive-data";
export const remoteInfo = () => { try { return JSON.parse(localStorage.getItem(REMOTE_KEY)); } catch { return null; } };
export const setRemote = has => localStorage.setItem(REMOTE_KEY, JSON.stringify({ has, checked: new Date().toLocaleString("ja-JP") }));
export async function checkRemote(token) {
  const has = (await retry(() => listFiles(token))).some(f => f.name === MANIFEST);
  setRemote(has); return has;
}
