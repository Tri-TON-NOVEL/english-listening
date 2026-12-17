// 「真・英文法大全」の項目と、ほかの教材（Forest の節・鬼100則の各項目）の対応。対応表は大全のデータ（taizen.json の links）にある
"use strict";
import { loadSet } from "./data.js";
export const itemsOf = data => (data?.parts || []).flatMap(p => p.chapters.flatMap(c => c.sections.flatMap(s => s.items.map(item => ({ ...item, part: p, chapter: c, section: s })))));
// ほかの教材の画面から使う。戻り値 (場所) => [{ id, name, page, href }]。大全を取り込んでいなければ、いつも空
export async function taizenFor(book) {
  const data = await loadSet("taizen"), items = new Map(itemsOf(data).map(x => [x.id, x]));
  return key => (data?.links[book]?.[key] || []).map(id => items.get(id)).filter(Boolean).map(x => ({ ...x, href: "taizen.html#/" + x.id }));
}
