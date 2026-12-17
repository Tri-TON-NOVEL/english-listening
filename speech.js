// 端末の声で英文を読み上げる（教科書・問題集と、記憶したフレーズの「聞く」）
"use strict";
const KEY = "books-speech-v1";
export const canSpeak = "speechSynthesis" in window;
export function speechSettings() { try { return { rate: 1, voice: "", ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { rate: 1, voice: "" }; } }
export const saveSpeech = s => localStorage.setItem(KEY, JSON.stringify(s));
export const englishVoices = () => canSpeak ? speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)) : [];
export function speak(text) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const s = speechSettings(), u = new SpeechSynthesisUtterance(text), v = englishVoices().find(x => x.name === s.voice);
  u.lang = "en-US"; u.rate = s.rate; if (v) { u.voice = v; u.lang = v.lang; }
  speechSynthesis.speak(u);
}
export const hush = () => { if (canSpeak) speechSynthesis.cancel(); };
document.addEventListener("click", e => { const b = e.target.closest?.("[data-say]"); if (b) speak(b.dataset.say); });

// 「聞く」「調べる」「記憶」の3つのボタン（どの本でも同じ）。own: 「聞く」を本の音声で流すとき true（押したときの動きは各画面で決める）
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function actButtons(text, ja, own = false) {
  const listen = own || canSpeak ? `<button type="button" class="say" ${own ? "data-listen" : `data-say="${esc(text)}"`} aria-label="読み上げる: ${esc(text)}">聞く</button>` : "";
  return `<span class="acts">${listen}<button type="button" class="look" title="選んだ単語をネットの辞書で調べる">調べる</button><button type="button" class="keep" data-phrase="${esc(text)}" data-ja="${esc(ja)}">記憶</button></span>`;
}
