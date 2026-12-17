// 読んだ履歴。節ごとに、読んだ日時（ミリ秒）を並べて端末の中に保存する。
// 形: { "tense/present": [1797494690482, …] }
const KEY = "grammar-book-reads-v1";
let undoData = null;

export function all() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return d && typeof d === "object" ? d : {}; } catch { return {}; }
}
function save(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { return false; }
  dispatchEvent(new Event("books-changed")); // 同期の予約
  return true;
}
export const of = key => all()[key] || [];
export function add(key, time = Date.now()) {
  const d = all(); d[key] = [...(d[key] || []), time].sort((a, b) => a - b); undoData = null;
  return save(d) ? time : null;
}
// match(key, time) が真の記録を消す。直前の状態を覚えておき、undo で戻せる。
export function remove(match) {
  const before = all(), d = {};
  for (const [key, times] of Object.entries(before)) { const rest = times.filter(t => !match(key, t)); if (rest.length) d[key] = rest; }
  if (save(d)) undoData = before;
}
export const canUndo = () => !!undoData;
export function undo() { if (undoData) save(undoData); undoData = null; }
export const forgetUndo = () => { undoData = null; };
export const onOtherTab = f => { // ほかのタブや同期で変わったとき
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) { undoData = null; f(); } });
  addEventListener("books-synced", () => { undoData = null; f(); });
};
