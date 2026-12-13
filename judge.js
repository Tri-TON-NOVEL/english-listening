// 音声入力の答え合わせ（聞き取った英語と正解の英語を、単語の並びで比べる）
"use strict";

const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const IS = new Set(["it", "that", "there", "he", "she", "what", "who", "where", "here", "how", "this"]);

// 比べやすい形の単語の並びにする（小文字・記号なし・短縮形はのばす・小さな数字は英語に）
export function tokens(text) {
  let s = String(text || "").toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[（(][^）)]*[）)]/g, " ")          // 括弧の中（言い換え）は比べない
    .replace(/\b(\d{1,2})\b/g, (m, n) => NUM[+n] ?? m)
    .replace(/%/g, " percent")
    .replace(/\bcan't\b/g, "can not").replace(/\bwon't\b/g, "will not").replace(/\bcannot\b/g, "can not")
    .replace(/n't\b/g, " not").replace(/'re\b/g, " are").replace(/'m\b/g, " am")
    .replace(/'ll\b/g, " will").replace(/'ve\b/g, " have").replace(/'d\b/g, " would")
    .replace(/\b(\w+)'s\b/g, (m, w) => IS.has(w) ? w + " is" : w === "let" ? "let us" : w + "s")
    .replace(/-/g, " ")
    .replace(/[^a-z0-9' ]+/g, " ").replace(/'/g, "");
  return s.split(/\s+/).filter(Boolean);
}

// 最長共通部分列で、正解の単語のうち言えたものに印を付ける
function lcsMarks(exp, got) {
  const n = exp.length, m = got.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i][j] = exp[i] === got[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const hit = new Array(n).fill(false), gotHit = new Array(m).fill(false);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (exp[i] === got[j]) { hit[i] = true; gotHit[j] = true; i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  return { hit, gotHit, common: L[0][0] };
}

// 例文: 正解の単語の 85% 以上を、余計な語が少なく言えたら正解
export function judgeSentence(expected, alts) {
  const exp = tokens(expected);
  let best = null;
  for (const a of alts) {
    const got = tokens(a);
    const { hit, gotHit, common } = lcsMarks(exp, got);
    const score = exp.length ? common / Math.max(exp.length, got.length) : 0;
    if (!best || score > best.score) best = { heard: a, score, hit, gotHit };
  }
  if (!best) return { ok: false, score: 0, heard: "", exp, hit: exp.map(() => false) };
  return { ok: best.score >= 0.85, score: best.score, heard: best.heard, exp, hit: best.hit, gotHit: best.gotHit };
}

// 単語: 聞き取った中に、その単語（熟語なら並び）がそのまま含まれていれば正解
export function judgeWord(word, alts) {
  const forms = String(word).split(/[\/,]|\s+or\s+/).map(tokens).filter(t => t.length);
  for (const a of alts) {
    const got = tokens(a), joined = got.join("");
    for (const t of forms) {
      for (let i = 0; i + t.length <= got.length; i++) if (t.every((w, k) => got[i + k] === w)) return { ok: true, score: 1, heard: a };
      if (t.length > 1 && joined.includes(t.join(""))) return { ok: true, score: 1, heard: a }; // e-mail / email など
    }
  }
  return { ok: false, score: 0, heard: alts[0] || "" };
}
