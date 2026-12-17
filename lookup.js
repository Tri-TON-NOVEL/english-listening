// 「調べる」ボタン。選んだ英単語を、ネットの辞書の新しいタブで開く（どの本でも共通）。
// class="look" のボタンを置けば動く。送るのは、選んだ言葉だけ。
"use strict";
// 別の辞書にするときは、ここを変える。
const dictionary = word => "https://ejje.weblio.jp/content/" + encodeURIComponent(word);
const MAX = 60; // 文をまるごと選んだときは、辞書では引けない

const picked = () => String(getSelection()).replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");

const hint = document.createElement("div");
hint.className = "lookHint"; hint.setAttribute("role", "status"); hint.setAttribute("popover", "manual"); // ダイアログの上にも出す
document.body.append(hint);
let timer;
const hide = () => { clearTimeout(timer); hint.textContent = ""; try { hint.hidePopover(); } catch {} };
export function tell(text) {
  hide(); hint.textContent = text;
  try { hint.showPopover(); } catch {}
  timer = setTimeout(hide, 4000);
}

// スマホでは、ボタンを押すと選択が外れることがある。押し始めた時点の言葉を覚えておく。
let held = "";
document.addEventListener("pointerdown", e => { held = e.target.closest?.(".look") ? picked() : ""; }, true);
document.addEventListener("mousedown", e => { if (e.target.closest?.(".look")) e.preventDefault(); }); // 選択を残す
document.addEventListener("click", e => {
  if (!e.target.closest?.(".look")) return;
  const word = picked() || held;
  held = "";
  if (!/[A-Za-z]/.test(word)) return tell("調べたい英単語を選んでから、「調べる」を押してください。");
  if (word.length > MAX) return tell("選んだ部分が長すぎます。単語か、短い語句を選んでください。");
  hide();
  open(dictionary(word), "_blank", "noopener");
});
