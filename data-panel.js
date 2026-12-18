// 設定 →「データ」。画面の形はどの本も同じで、本ごとに違うこと（何を選ぶか・何がそろえばよいか）は SPEC にまとめる
"use strict";
import { BOOK, BOOKS, SET, SETS, DATASETS, DATASET_NAME, material, quiz, pagesOfPart, levelsOfPart } from "./book.js";
import { authorize, uploadFromPc, downloadToDevice, deviceState, checkDevice, clearDevice, diagnose, CLIENT_KEY, importFromFiles, classifyFiles, wrongBook, remoteInfo, setRemote, checkRemote } from "./drive.js";
import { $, esc, isBusy, setBusy, goBook, BUSY_TEXT } from "./ui.js";

const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canPickDir = "webkitdirectory" in document.createElement("input") && !isApple;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const SOUNDS = { key: "sounds", label: "Sounds フォルダ", accept: ".mp3,audio/mpeg", keep: /\.mp3$/i, sum: fs => `英語の音声 ${classifyFiles(fs).en.size} 件` };
const quizSpec = (audio, what) => ({
  uses: `問題データの <b>${quiz?.file}</b> と、${what}（${audio} など）の <b>Sounds フォルダ</b>。`,
  local: `この端末で問題データ（${quiz?.file}）と Sounds フォルダを選んで取り込みます。問題データを直したときは、問題データだけ選べば入れ替わります（音声と記録はそのまま）。`,
  ios: "Sounds は中の mp3 を全部選びます。",
  slots: [{ key: "dist", label: `問題データ（${quiz?.file}）`, file: true, accept: ".json,application/json", keep: /\.json$/i, sum: fs => classifyFiles(fs).data ? "問題データ あり" : `${quiz.file} ではありません` }, SOUNDS],
  canImport: p => !!classifyFiles(p.dist).data, canUpload: p => !!classifyFiles(p.dist).data && !!p.sounds.length
});
// 教科書・鬼シリーズ：1つのフォルダに、文章（json）と原本の画像（jpg）が入っている。リスニングの鬼は本の音声（ltrack-001.mp3 など）も
const pagesText = fs => {
  const { data, page } = classifyFiles(fs);
  return [`${material.file} ${data ? "あり" : "なし"}`, ...material.parts.map(p => { const all = pagesOfPart(p), n = all.filter(f => page.has(f)).length; return `${n === all.length ? "✓ " : ""}${p.name}${p.ext ? "" : " の原本"} ${n} / ${all.length} ${p.ext ? "個" : "枚"}`; })].join("\n");
};
const bookSpec = (choices) => ({
  uses: `<b>books-data</b> の中の <b>${material?.folder}</b> フォルダ（文章の ${material?.file} と、原本の画像 ${material?.parts[0].id}-001.jpg など${material?.parts.some(p => p.ext) ? "。リスニングの鬼の音声 ltrack-001.mp3 なども" : ""}）。`,
  local: `この端末で ${material?.folder} フォルダを選んで取り込みます。文章を直したときは、${material?.file} だけ選べば入れ替わります（原本の画像と記録はそのまま）。`,
  ios: `${material?.folder} フォルダの中のファイルを全部選びます（何回かに分けてもかまいません）。`,
  pickLabel: "取り込む原本", choices,
  slots: [{ key: "dist", label: `${material?.folder} フォルダ`, accept: ".json,.jpg,.mp3,application/json,image/jpeg,audio/mpeg", keep: /\.(json|jpg|mp3)$/i, sum: pagesText }],
  canImport: p => !!classifyFiles(p.dist).data,
  canUpload: p => { const { data, page } = classifyFiles(p.dist); return !!data && material.parts.every(x => pagesOfPart(x).every(f => page.has(f))); }
});
const parts = (...ids) => () => material.parts.filter(p => ids.includes(p.id)).flatMap(levelsOfPart);
const SPEC = {
  uew: () => ({
    uses: "<b>dist フォルダ</b>（data.json と日本語の音声）と、本の音声の <b>Sounds フォルダ</b>。",
    local: "この端末で dist フォルダと Sounds フォルダを選んで取り込みます。",
    ios: "dist は data.json と ja の中、Sounds は中の各フォルダの mp3 を全部選びます。",
    pickLabel: "取り込むレベル",
    choices: [["すべて（約1.1GB）", null], ...[1, 4, 7, 10].map((a, i) => [`レベル${a}〜${a + 2}（第${i + 1}巻）`, () => range(a, a + 2)])],
    slots: [{ key: "dist", label: "dist フォルダ", accept: ".json,.m4a,application/json,audio/mp4,audio/x-m4a", keep: /\.(json|m4a)$/i, sum: fs => { const { data, ja } = classifyFiles(fs); return `data.json ${data ? "あり" : "なし"}・日本語の音声 ${ja.size} 件`; } }, SOUNDS],
    canImport: p => !!classifyFiles(p.dist).data && !!p.sounds.length, canUpload: p => !!classifyFiles(p.dist).data && !!p.sounds.length
  }),
  deru: () => quizSpec("Deru1000_0001.mp3", "本の音声"),
  goi: () => quizSpec("Goi1000_0001.mp3", "合成音"),
  forest: () => bookSpec([["すべて（約230MB）", null], ["なし（文章だけ）", () => []]]),
  taizen: () => bookSpec([["すべて（約350MB）", null], ["なし（目次だけ）", () => []]]),
  oni: () => bookSpec([["5冊すべて（リスニングの音声も。約540MB）", null], ["英文法の鬼だけ（約70MB）", parts("grammar")], ["ライティングの鬼だけ（約70MB）", parts("writing")], ["英熟語の鬼だけ（約70MB）", parts("idioms")], ["1000問だけ（約150MB）", parts("oniq")], ["英文法の鬼と1000問（約220MB）", parts("grammar", "oniq")], ["リスニングの鬼だけ（音声も。約180MB）", parts("listening", "ltrack")], ["英文法とライティング（約140MB）", parts("grammar", "writing")], ["英文法・ライティング・英熟語（約210MB）", parts("grammar", "writing", "idioms")], ["5冊の原本（音声なし。約430MB）", parts("grammar", "writing", "idioms", "listening", "oniq")], ["なし（文章だけ）", () => []]])
};
const spec = SPEC[SET]();
const picked = { a: {}, b: {} };
for (const g of ["a", "b"]) for (const s of spec.slots) picked[g][s.key] = [];
const filesOf = g => Object.values(picked[g]).flat();

const HTML = `
  <fieldset>
    <legend>どの本のデータを取り込むか</legend>
    <select id="d-book" aria-label="取り込むデータ"></select>
    <p class="hint">使うもの：${spec.uses}</p>
    <p class="hint">選ぶと、下の欄がその本のものに替わります（左上の選択も一緒に替わります）。</p>
  </fieldset>
  <fieldset>
    <legend>この端末のデータ（${esc(DATASET_NAME)}）</legend>
    <p id="d-device" class="hint pre"></p>
    ${spec.choices ? `<label>${spec.pickLabel} <select id="d-levels">${spec.choices.map(([name], i) => `<option value="${i}">${name}</option>`).join("")}</select></label>
    <p class="hint">下の A・B どちらの取り込みにも使います。</p>` : ""}
    <progress id="d-progress" max="1" value="0" hidden></progress>
    <p id="d-status" class="hint" aria-live="polite"></p>
  </fieldset>
  <fieldset>
    <legend>A. Google Drive を通して取り込む</legend>
    <p class="hint">① PC から自分の Google Drive（アプリ専用の場所。Drive の一覧には出ません）へ保存し、② 各端末で Drive から取り込みます。</p>
    <div id="d-upload-box" class="d-step">
      <p class="d-step-title">① PC から Google Drive へ保存（PC の Chrome / Edge で）</p>
      ${spec.slots.map(s => `<div class="pick-slot" data-group="a" data-key="${s.key}"></div>`).join("")}
      <div class="row"><button type="button" id="d-upload" class="btn primary" disabled>Google Drive に保存</button></div>
    </div>
    <div class="d-step">
      <p class="d-step-title">② Google Drive からこの端末に取り込む</p>
      <div class="row"><button type="button" id="d-check" class="btn small">Google Drive を確かめる</button></div>
      <p class="hint" id="d-remote"></p>
      <div class="row"><button type="button" id="d-download" class="btn primary" disabled>Google Drive から取り込む</button></div>
    </div>
  </fieldset>
  <fieldset id="d-local">
    <legend>B. フォルダから取り込む（Google を使わない）</legend>
    <p class="hint">${spec.local}</p>
    ${spec.slots.map(s => `<div class="pick-slot" data-group="b" data-key="${s.key}"></div>`).join("")}
    ${canPickDir ? "" : `<p class="hint">iPhone・iPad ではフォルダを選べないので、「ファイルを追加」を押し、「ファイル」でフォルダを開いて「選択」→ 全部を選びます。${spec.ios}</p>`}
    <div class="row"><button type="button" id="d-l-import" class="btn primary" disabled>選んだものから取り込む</button></div>
  </fieldset>
  <fieldset>
    <legend>Google の設定</legend>
    <p class="hint">「同期する」（学習の記録を iPhone・iPad・Windows で共有）と、上の A で使います（B の取り込みには不要）。</p>
    <label>OAuth クライアント ID <input type="text" id="d-client" autocomplete="off" spellcheck="false" placeholder="xxxx.apps.googleusercontent.com"></label>
    <p class="hint">Google Cloud の「ウェブ アプリケーション」の OAuth クライアント ID（暗記カードと同じものを使えます）。</p>
    <div class="row"><button type="button" id="d-test" class="btn">接続テスト</button><button type="button" id="d-copy" class="btn" hidden>結果をコピー</button></div>
    <pre id="d-diag" class="diag" hidden></pre>
  </fieldset>
  <fieldset>
    <legend>この端末のデータを消す（${esc(DATASET_NAME)}）</legend>
    <p class="hint">取り込んだ「${esc(DATASET_NAME)}」のデータ${material ? "と原本の画像" : "と音声"}だけを、この端末から消します（Google Drive や元のフォルダのデータと、学習の記録は消えません）。</p>
    <div class="row"><button type="button" id="d-clear" class="btn danger">この端末のデータを消す</button></div>
  </fieldset>`;

// hooks: { version, before(): 取り込む前に音を止める, loaded(): 取り込んだデータを読み直す, sync(): 許可が取れたので記録も同期する, describe(state): 端末のデータの説明 }
export function setupData(hooks) {
  document.querySelector("#settings-dialog [data-panel=data]").innerHTML = HTML;
  const status = t => { $("d-status").textContent = t; };
  const levels = () => spec.choices?.[$("d-levels").value][1]?.() ?? null;

  // 本の一覧：この端末に取り込んであるかも添える
  let stores = null; // 端末に実際にある保存場所の名前
  function renderBooks() {
    const has = id => localStorage.getItem(id + "-book-state") && (!stores || stores.includes(id + "-book-v1"));
    $("d-book").replaceChildren(...Object.entries(DATASETS).map(([id, name]) => new Option(name + (has(id) ? "（取り込み済み）" : "（まだ）"), id)));
    $("d-book").value = SET;
  }
  $("d-book").onchange = e => {
    const id = Object.keys(BOOKS).find(b => BOOKS[b].set === e.target.value);
    if (!goBook(id, { openData: true })) { $("d-book").value = SET; status(BUSY_TEXT); }
  };
  function renderDevice() {
    renderBooks();
    const st = deviceState(), packs = Object.values(st?.packs || {});
    const size = (packs.reduce((a, p) => a + p.size, 0) / 1048576).toFixed(0) + "MB", made = `データ作成 ${st?.built ? new Date(st.built).toLocaleString("ja-JP") : "-"}`;
    const have = p => { const want = levelsOfPart(p), lv = new Set(packs.map(x => x.level)); return want.every(l => lv.has(l)) ? "✓ あり" : want.some(l => lv.has(l)) ? "一部だけ（もう一度取り込むと続きから）" : "なし"; };
    $("d-device").textContent = !st ? hooks.dev?.() || "まだ取り込んでいません。"
      : material ? `取り込み済み（${material.parts.some(p => p.ext) ? "原本の画像と音声" : "原本の画像"} ${size}）／${made}\n` + material.parts.map(p => `${p.name}${p.ext ? "" : " の原本"}：${have(p)}`).join("\n")
      : `取り込み済み: ${hooks.describe(packs)}（音声 ${size}）／${made}`;
  }
  function renderSlots() {
    for (const el of document.querySelectorAll(".pick-slot")) {
      const { group, key } = el.dataset, s = spec.slots.find(x => x.key === key), fs = picked[group][key], wrong = fs.length && wrongBook(filesOf(group));
      const st = el.querySelector(".pick-state");
      st.textContent = wrong ? `⚠ これは「${wrong}」のデータのようです。「${DATASET_NAME}」のものを選んでください。` : fs.length ? s.sum(fs) : "まだ選んでいません";
      st.classList.toggle("warn", !!wrong);
      el.querySelector(".pick-reset").hidden = !fs.length;
    }
    $("d-l-import").disabled = isBusy() || !spec.canImport(picked.b);
    $("d-upload").disabled = isBusy() || !spec.canUpload(picked.a);
  }
  // ② は、Drive にデータがあると分かってから押せる
  function renderRemote() {
    const r = remoteInfo();
    $("d-remote").textContent = !r ? "Google Drive にデータがあるか、まだ確かめていません。" : r.has ? `Google Drive にデータがあります（${r.checked} に確認）。` : `Google Drive にデータがありません（${r.checked} に確認）。先に ① で PC から保存してください。`;
    $("d-download").disabled = isBusy() || !r?.has;
    $("d-check").disabled = $("d-clear").disabled = $("d-test").disabled = isBusy();
  }
  const render = () => { renderSlots(); renderRemote(); renderDevice(); };

  for (const el of document.querySelectorAll(".pick-slot")) {
    const { group, key } = el.dataset, s = spec.slots.find(x => x.key === key), fs = picked[group][key];
    const dir = !s.file && (canPickDir || group === "a"); // A の ① は PC だけで出る
    el.innerHTML = `<span class="pick-name">${s.label}</span>
      <label class="btn small file-btn">${s.file ? "ファイルを選ぶ" : dir ? "フォルダを選ぶ" : "ファイルを追加"}<input type="file" ${s.file ? "" : "multiple"} hidden ${dir ? "webkitdirectory" : `accept="${s.accept}"`}></label>
      <button type="button" class="btn small pick-reset" hidden>選び直す</button>
      <span class="pick-state hint pre"></span>`;
    el.querySelector("input").onchange = e => {
      if (isBusy()) return;
      if (dir || s.file) fs.length = 0; // フォルダは選び直し。ファイルは足していく（同じ名前は、あとから選んだものに替える）
      const pathOf = f => (f.webkitRelativePath || "") + "|" + f.name, chosen = new Map(fs.map(f => [pathOf(f), f]));
      for (const f of e.target.files) if (s.keep.test(f.name)) chosen.set(pathOf(f), f);
      fs.length = 0; for (const f of chosen.values()) fs.push(f);
      e.target.value = ""; renderSlots();
    };
    el.querySelector(".pick-reset").onclick = () => { if (!isBusy()) { fs.length = 0; renderSlots(); } };
  }

  // 進み具合（バーと文）は、押したボタンのすぐ下に出す
  let button = null;
  $("settings-dialog").addEventListener("click", e => { const b = e.target.closest("[data-panel=data] button"); if (b) button = b; }, true);
  async function run(action) {
    if (isBusy()) return;
    setBusy(true); render();
    const bar = $("d-progress"); bar.hidden = false; bar.value = 0;
    const row = button?.closest(".row");
    if (row) { row.after(bar, $("d-status")); requestAnimationFrame(() => $("d-status").scrollIntoView({ block: "nearest", behavior: "smooth" })); }
    const progress = (text, ratio) => { status(text); if (ratio != null) bar.value = ratio; };
    try { progress(await action(progress), 1); }
    catch (e) {
      status(e.message);
      // 接続テストで見られるよう、最後のエラーを覚えておく
      localStorage.setItem("uew-last-error", JSON.stringify({ at: new Date().toLocaleString("ja-JP"), name: e.name, message: e.message, status: e.status || "" }));
    } finally { setBusy(false); bar.hidden = true; render(); }
  }
  const withGoogle = action => {
    const id = $("d-client").value.trim();
    if (!id.endsWith(".apps.googleusercontent.com")) { status("Google の OAuth クライアント ID を入力してください。"); $("d-client").focus(); return; }
    localStorage.setItem(CLIENT_KEY, id);
    return run(async progress => { progress("Google に接続中…"); const token = await authorize(id), msg = await action(token, progress); hooks.sync(); return msg; });
  };
  $("d-client").addEventListener("change", () => localStorage.setItem(CLIENT_KEY, $("d-client").value.trim()));
  $("d-upload").onclick = () => withGoogle(async (token, progress) => { const msg = await uploadFromPc(token, filesOf("a"), [], progress); setRemote(true); return msg; });
  $("d-check").onclick = () => withGoogle(async token => await checkRemote(token) ? "Google Drive にデータがあります。取り込めます。" : "Google Drive にデータがありません。先に ① で PC から保存してください。");
  $("d-download").onclick = () => withGoogle(async (token, progress) => { hooks.before(); const msg = await downloadToDevice(token, progress, levels()); setRemote(true); await hooks.loaded(); return msg; });
  $("d-l-import").onclick = () => run(async progress => { hooks.before(); const msg = await importFromFiles(filesOf("b"), progress, levels()); await hooks.loaded(); return msg; });
  $("d-clear").onclick = async () => {
    if (isBusy() || !confirm(`この端末に保存した「${DATASET_NAME}」のデータ${material ? "と原本の画像" : "と音声"}を消します。Google Drive のデータと学習の記録は消えません。よろしいですか？`)) return;
    hooks.before(); await clearDevice(); location.reload();
  };
  $("d-test").onclick = async () => {
    if (isBusy()) return;
    setBusy(true); render();
    const out = $("d-diag"); out.hidden = false; out.textContent = ""; $("d-copy").hidden = true;
    const log = line => { out.textContent += line + "\n"; out.scrollTop = out.scrollHeight; };
    const id = $("d-client").value.trim();
    if (id) localStorage.setItem(CLIENT_KEY, id);
    try {
      const last = localStorage.getItem("uew-last-error");
      if (last) { const e = JSON.parse(last); log(`前回のエラー（${e.at}）: ${e.name} ${e.status} ${e.message}`); }
      log(`アプリの版: ${hooks.version}`); log(`本: ${DATASET_NAME}`); log(`選んだファイル: ${filesOf("a").length} 件`);
      await diagnose(id, log, filesOf("a"));
    } catch (e) { log("NG  予期しないエラー：" + e.name + " " + e.message); }
    finally { setBusy(false); render(); $("d-copy").hidden = false; }
  };
  $("d-copy").onclick = async () => {
    try { await navigator.clipboard.writeText($("d-diag").textContent); $("d-copy").textContent = "コピーしました"; }
    catch { $("d-copy").textContent = "コピーできません（選んでコピーしてください）"; }
    setTimeout(() => { $("d-copy").textContent = "結果をコピー"; }, 2000);
  };
  // 文が変わったら（終わったときの長い文も）見える所までスクロール
  new MutationObserver(() => { if ($("settings-dialog").open) $("d-status").scrollIntoView({ block: "nearest" }); }).observe($("d-status"), { childList: true, characterData: true, subtree: true });
  // 取り込みの途中は、設定を閉じても続く。閉じる前に何をしているか分かるよう、Esc では閉じない
  $("settings-dialog").addEventListener("cancel", e => { if (isBusy()) e.preventDefault(); });
  return () => { // 設定を開くたびに呼ぶ
    $("d-client").value = localStorage.getItem(CLIENT_KEY) || "";
    $("d-upload-box").hidden = !canPickDir; // フォルダを選べない端末では ① を出さない
    render();
    if (!isBusy()) checkDevice().then(() => caches.keys()).then(k => { stores = k; if (!isBusy()) renderDevice(); }).catch(() => {});
  };
}
