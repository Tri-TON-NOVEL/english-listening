// 表示・読み上げ用の文字列処理（ブラウザ機能に依存しない。データ作成ツールからも使う）
"use strict";

// 単語の日本語（first = 最初の品詞の意味だけ / all = すべての意味）
export function wordJa(w, scope) {
  const senses = w.senses.filter(s => s.text);
  if (!senses.length) return "";
  if (scope === "first") return senses[0].text;
  return senses.map(s => s.text).join("。");
}

// 読み上げ用に記号を整える
export function cleanJa(text) {
  return String(text || "")
    .replace(/[（(][^）)]*[A-Za-z][^）)]*[）)]/g, "")  // 英語を含む補足（「（以上は a blur で）」など）は読まない
    .replace(/[［\[【][^］\]】]*[］\]】]/g, "")       // ［ ］は言い換えなので読まない（「恐喝［ゆすり］で得た」→「恐喝で得た」）
    .replace(/[（(]([^）)]*)[）)]/g, "$1")
    .replace(/(\.\.\.|…|･･･)+/g, "")                    // 「…を持っている」の「…」は読まない
    .replace(/[～~〜]/g, "なになに")                     // 「…を～の状態にする」→「をなになにの状態にする」
    .replace(/、{2,}/g, "、").replace(/^[、。\s]+|[、\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
