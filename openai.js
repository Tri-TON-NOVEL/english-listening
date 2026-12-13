// OpenAI API：例文の文構造の解説と、その読み上げ音声
// API キーはこの端末の localStorage にだけ置く（各端末で入力する）。
"use strict";

export const OPENAI_KEY = "uew-openai-key";
export const OPENAI_MODEL = "uew-openai-model";
export const OPENAI_VOICE = "uew-openai-voice";
export const DEFAULT_MODEL = "gpt-5-mini";
export const DEFAULT_VOICE = "nova";
const TTS_MODEL = "gpt-4o-mini-tts";

const key = () => (localStorage.getItem(OPENAI_KEY) || "").trim();
export const hasOpenAI = () => !!key();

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

const SYSTEM = `あなたは日本の大学受験・TOEIC 向けの英文法の先生です。与えられた英文の構造を、日本語で詳しく、しかし簡潔に解説します。
次の JSON だけを返してください：
{"display": "画面に出す解説", "speech": "読み上げ用の解説"}
display（画面用）には、次をこの順で、見出し【】付きで書く：
【文型】主語(S)・動詞(V)・目的語(O)・補語(C)・修飾語(M)を、英文の該当部分を [ ] でくくって示す（例：[I]S [have]V [enough money]O [to buy the book]M）。
【構造】節（主節・従属節）や句（不定詞・分詞・動名詞・前置詞句など）が何に係り、どんな働きをしているか。
【ポイント】語法・熟語・時制・文法上の注意点を2〜4個、箇条書き（「・」で始める）。
【訳】直訳と、自然な訳。
speech（読み上げ用）は、同じ内容を耳で聞いて分かる話し言葉の日本語にする。記号（[ ] S V O C M など）や箇条書きの記号は使わず、「主語は I、動詞は have、目的語は enough money です」のように言う。英語の部分は英語のまま書く。全体で 600 字以内。`;

// 例文の文構造の解説。返り値 { display, speech, model }
export async function explainSentence(s) {
  const model = (localStorage.getItem(OPENAI_MODEL) || "").trim() || DEFAULT_MODEL;
  const user = `英文：${s.en}\n参考の和訳：${s.ja}`;
  const r = await call("chat/completions", {
    model,
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
    response_format: { type: "json_object" }
  });
  const j = await r.json();
  let out = null;
  try { out = JSON.parse(j.choices?.[0]?.message?.content || ""); } catch {}
  if (!out?.display) throw new Error("OpenAI の返事を読み取れませんでした。もう一度押してください。");
  return { display: String(out.display), speech: String(out.speech || out.display), model, at: Date.now() };
}

// 解説の読み上げ音声（mp3 の Blob）
export async function speakText(text) {
  const voice = (localStorage.getItem(OPENAI_VOICE) || "").trim() || DEFAULT_VOICE;
  const r = await call("audio/speech", {
    model: TTS_MODEL, voice, input: text.slice(0, 4000), response_format: "mp3",
    instructions: "日本語の英文法の先生として、落ち着いた自然な口調で、はっきり読んでください。英語の部分は自然な英語の発音で読んでください。"
  });
  return r.blob();
}
