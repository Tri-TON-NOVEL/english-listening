// 例文の文構造の解説を作る
//   ChatGPT（Web）に貼る問い合わせ文（無料。答えは画面で貼り付けて保存する）
//   OpenAI API で自動作成（有料。API キーはこの端末の localStorage にだけ置く）
"use strict";

export const OPENAI_KEY = "uew-openai-key";
export const OPENAI_MODEL = "uew-openai-model";
export const DEFAULT_MODEL = "gpt-5-mini";

const key = () => (localStorage.getItem(OPENAI_KEY) || "").trim();
export const hasOpenAI = () => !!key();

const RULES = `次の形で、見出し【】付きで書いてください。
【文型】主語(S)・動詞(V)・目的語(O)・補語(C)・修飾語(M)を、英文の該当部分を [ ] でくくって示す（例：[I]S [have]V [enough money]O [to buy the book]M）。
【構造】節（主節・従属節）や句（不定詞・分詞・動名詞・前置詞句など）が何に係り、どんな働きをしているか。
【ポイント】語法・熟語・時制・文法上の注意点を2〜4個、「・」で始まる箇条書きで。
【訳】直訳と、自然な訳。
【熟語の成り立ち】文中に熟語・決まった言い回し（句動詞を含む）があるときだけ、一番最後に書く。熟語ごとに、元の意味からどうして今の意味になったか、語源や歴史などのちょっとしたトリビアを2〜3文で。由来がはっきりしないものは「諸説ある」「はっきりしない」と書き、作り話はしない。熟語がなければ、この見出しごと書かない。
表や太字などの装飾は使わず、普通の文章で書いてください。`;

// 4択問題（でる1000問）：問題・選択肢・正解も渡し、選択肢の違いも聞く
const QUIZ_RULE = "【選択肢】正解の根拠と、ほかの選択肢がなぜ合わないかを、(A)〜(D) ごとに品詞・文法・意味で1〜2文ずつ。";
const quizText = s => s.quiz ? `

問題：${s.quiz.stem}
${["A", "B", "C", "D"].map(a => `(${a}) ${s.quiz.choices[a]}`).join("\n")}
正解：(${s.quiz.answer})` : "";
const userText = s => `英文：${s.en}${s.ja ? `\n参考の和訳：${s.ja}` : ""}${quizText(s)}`;
const rulesFor = s => s.quiz ? RULES.replace("【訳】", QUIZ_RULE + "\n【訳】") : RULES;

// ChatGPT（Web）に貼る問い合わせ文
export function webPrompt(s) {
  return `あなたは英文法の先生です。次の英文の構造を、日本語で詳しく、しかし簡潔に解説してください。
${rulesFor(s)}

${userText(s)}`;
}

async function call(path, body) {
  if (!key()) throw new Error("設定で OpenAI の API キーを入れてください。");
  let r;
  try {
    r = await fetch("https://api.openai.com/v1/" + path, {
      method: "POST",
      headers: { Authorization: "Bearer " + key(), "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch { throw new Error("OpenAI と通信できませんでした。"); }
  if (!r.ok) {
    let msg = ""; try { msg = (await r.json()).error?.message || ""; } catch {}
    throw new Error(r.status === 401 ? "OpenAI の API キーが正しくありません。"
      : r.status === 429 ? "OpenAI の利用上限か、使える残高に達しました（" + msg + "）。"
      : `OpenAI のエラー（HTTP ${r.status}${msg ? "：" + msg : ""}）。`);
  }
  return r;
}

// API で解説を作る。返り値 { display, speech, model, at }
export async function explainSentence(s) {
  const model = (localStorage.getItem(OPENAI_MODEL) || "").trim() || DEFAULT_MODEL;
  const system = `あなたは日本の英文法の先生です。与えられた英文の構造を、日本語で詳しく、しかし簡潔に解説します。
次の JSON だけを返してください：{"display": "画面に出す解説", "speech": "読み上げ用の解説"}
display は、${rulesFor(s)}
speech は、同じ内容（熟語の成り立ちがあればそれも）を耳で聞いて分かる話し言葉の日本語にする。記号（[ ] S V O C M など）や箇条書きの記号は使わず、「主語は I、動詞は have です」のように言う。英語の部分は英語のまま書く。800 字以内。`;
  const r = await call("chat/completions", {
    model,
    messages: [{ role: "system", content: system }, { role: "user", content: userText(s) }],
    response_format: { type: "json_object" }
  });
  const j = await r.json();
  let out = null;
  try { out = JSON.parse(j.choices?.[0]?.message?.content || ""); } catch {}
  if (!out?.display) throw new Error("OpenAI の返事を読み取れませんでした。もう一度押してください。");
  return { display: String(out.display), speech: String(out.speech || ""), model, at: Date.now() };
}
