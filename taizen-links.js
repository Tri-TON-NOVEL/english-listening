// 「真・英文法大全」の項目と、ほかの教材（Forest の節・鬼100則の各項目）の対応。対応表は大全のデータ（taizen.json の links）にある
"use strict";
import { loadSet } from "./data.js";
export const itemsOf = data => (data?.parts || []).flatMap(p => p.chapters.flatMap(c => c.sections.flatMap(s => s.items.map(item => ({ ...item, part: p, chapter: c, section: s })))));
// ほかの教材の画面から使う。戻り値 (場所) => [{ id, name, page, href }]。大全を取り込んでいなければ、いつも空
export async function taizenFor(book) {
  const data = await loadSet("taizen"), items = new Map(itemsOf(data).map(x => [x.id, x]));
  return key => (data?.links[book]?.[key] || []).map(id => items.get(id)).filter(Boolean).map(x => ({ ...x, href: "taizen.html#/" + x.id }));
}

// ---------- さくいん（巻末の索引。語句 → 印刷ページ） ----------
// 戻り値 { search(文字), forQuiz(問題), forText(文), pageLinks(語句) }。大全を取り込んでいなければ null
const normText = s => s.normalize("NFKC").toLowerCase().replace(/[〜~…]/g, " ").replace(/\s+/g, " ").trim();
const GAP = "(?:\\S+ ){0,3}", SOME = "(?:\\S+ ){0,2}";
const FORMS = { be: "(?:be|is|are|was|were|been|being|am)", "one's": "(?:my|your|his|her|its|our|their|one's)", oneself: "(?:myself|yourself|himself|herself|itself|ourselves|yourselves|themselves|oneself)" };
const WEAK = new Set(["be", "is", "are", "was", "were", "am", "been", "being"]); // これだけでは手がかりにならない語
const PLAIN = new Set("for to of in on at by with from it so that the a an as than more less most and or not this there".split(" ")); // 間を空けた言い回しが、これらの語だけなら当てない（for 人 to 〜 など。広く当たりすぎる）
const COMMON = new Set("i you me he she we they my your his her our their have has had do does did get go make take who what which one like".split(" ")); // 1語だけの索引の語句なら、文章に出ても手がかりにしない
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 索引の語句を、英文に当てる形にする。人・名詞・A・〜 などは「何語か入る」。literal は、そのまま書いてある英単語
function pattern(term) {
  const parts = [], literal = [];
  const t = term.replace(/\{[^}]*\}/g, " {} ").replace(/\[(?:because|[^\]]* )[^\]]*\]/g, " ~ ").replace(/[〜~…]|\.\.\./g, " ~ ").replace(/[぀-ヿ一-鿿]+/g, " ~ ").replace(/[＋+,?!()（）]/g, " ").replace(/(^|\s)\.(?=\s|$)/g, " "); // 「〜 .」のように1つだけ離れた点は、文の終わりの印
  for (const w of t.split(/\s+/).filter(Boolean)) {
    if (w === "{}") parts.push(SOME);
    else if (w === "~" || /^(A|B|C|X|S|V|O|OC|SV|VS|sv|s|vs|V₁|V₂)\.?$/.test(w)) parts.push(GAP);
    else if (w === "-ing") parts.push("\\w+ing ");
    else if (/^p\.p\.?$/.test(w)) parts.push("\\w+(?:ed|en|wn|t) ");
    else {
      const m = /^([\w'-]+)(?:\[([^\]]+)\])?\.?$/.exec(w.toLowerCase().replace(/’/g, "'"));
      if (!m) return null;
      const alts = [m[1], ...(m[2] ? m[2].split("/") : [])];
      literal.push(...alts); parts.push((alts.length > 1 ? `(?:${alts.map(esc).join("|")})` : FORMS[m[1]] || esc(m[1])) + " ");
    }
  }
  while (parts[0] === GAP || parts[0] === SOME) parts.shift();
  while (parts.at(-1) === GAP || parts.at(-1) === SOME) parts.pop();
  const gap = parts.includes(GAP) || parts.includes(SOME);
  return parts.length ? { re: new RegExp(" " + parts.join("")), literal, loose: gap && literal.every(w => WEAK.has(w) || PLAIN.has(w)) } : null;
}
export async function taizenIndex() {
  const data = await loadSet("taizen");
  if (!data?.index) return null;
  const items = itemsOf(data), printed = data.printed;
  const all = [...data.index.ja.map(e => ({ ...e, ja: true })), ...data.index.en];
  const itemOf = p => { const n = printed.indexOf(p); return items.find(x => x.from <= n && n <= x.to); };
  const pageLinks = e => e.p.map(p => { const x = itemOf(p); return { page: p, href: "taizen.html#/" + (x ? x.id : "") + "/" + p, item: x }; });
  const search = text => {
    const words = normText(text).split(" ").filter(Boolean);
    if (!words.length) return [];
    const hit = all.filter(e => { const t = normText((e.u ? e.u + " " : "") + e.t); return words.every(w => t.includes(w)); });
    const head = e => normText(e.t).startsWith(words.join(" ")) ? 0 : 1; // 書き出しが合うものを先に
    return hit.sort((a, b) => head(a) - head(b));
  };
  let pats = null;
  // 問題（空所に正解を入れた英文 s.en と、正解の語）に合う索引の語句。いくつもの語からなる言い回しを先に、最大 3 つ
  const forQuiz = s => {
    const q = s.quiz, answer = normText(q.choices[q.answer] || ""), point = normText((q.point || "").split("\n")[0]);
    if (!answer) return [];
    pats ??= data.index.en.map(e => ({ e, p: pattern(e.t) })).filter(x => x.p);
    const text = " " + normText(s.en).replace(/[^\w' -]+/g, " ").replace(/\s+/g, " ") + " ", need = answer.split(" ");
    const phrase = pats.filter(({ p }) => !p.loose && p.literal.filter(w => !WEAK.has(w)).length >= 2 && need.every(w => p.literal.includes(w)) && p.re.test(text)).sort((a, b) => b.p.literal.length - a.p.literal.length).map(x => x.e);
    const same = data.index.en.filter(e => { if (/[〜~…]|[\u3040-\u9fff]/.test(e.t)) return false; const t = normText(e.t); return t === answer || (point && t === point); });
    return [...new Set([...phrase, ...same])].slice(0, 3);
  };
  // 教科書の節・鬼100則の項目の題名などに出てくる索引の語句（日本語の文法用語と、英語の言い回し）。長いものを先に、最大 max 個
  const bare = s => s.normalize("NFKC").replace(/[〜~…\s]/g, "");
  // ja: 日本語の用語を探す文　en: 英語の言い回しを探す文（題名の例文まで見ると、you・did などが当たりすぎるので分ける）
  const forText = ({ ja: jaText, en: enText = jaText }, max = 6) => {
    const ja = bare(jaText), en = " " + normText(enText).replace(/[^\w' -]+/g, " ").replace(/\s+/g, " ") + " ";
    pats ??= data.index.en.map(e => ({ e, p: pattern(e.t) })).filter(x => x.p);
    const hits = [
      ...data.index.ja.filter(e => { const t = bare(e.t); return t.length >= 2 && /[\u3040-\u9fff]/.test(t) && (t.length > 2 ? ja.includes(t) : new RegExp(`(?<![\\u4e00-\\u9fff])${t}(?![\\u4e00-\\u9fff])`).test(ja)); }),
      ...pats.filter(({ e, p }) => !p.loose && !/^[A-Z] /.test(e.t) && (p.literal.length > 1 || (!COMMON.has(p.literal[0]) && normText(e.t) === p.literal[0])) && p.literal.some(w => !WEAK.has(w) && !PLAIN.has(w)) && p.re.test(en)).map(x => x.e)
    ];
    const seen = new Set(), keys = hits.map(e => bare(e.t).toLowerCase());
    return hits.filter((e, i) => !keys.some(k => k !== keys[i] && k.includes(keys[i])))   // 長い語句の一部（「仮定法過去」の中の「仮定法」など）は出さない
      .filter(e => { const k = bare(e.t).toLowerCase(); return !seen.has(k) && seen.add(k); })
      .sort((a, b) => bare(b.t).length - bare(a.t).length).slice(0, max);
  };
  return { search, forQuiz, forText, pageLinks };
}
