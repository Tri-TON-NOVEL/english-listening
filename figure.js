// 時間の図。横軸は左が過去、右が未来。x は 0〜100 で、50 が「今」。
// 行の中身: band=[始,終] 続く状態 / dots=[…] くり返し・1回の動作 / bar=[始,終] 途中の動作 / arrow=[始,終] 過去から今へのつながり
// at=[位置,"短い名前"] 今以外の、見ている時点（bar の済んだ部分も、過去の at があればそこまで塗る）
const X = v => 14 + v * 3.32;
const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function timeline(rows, alt) {
  const H = 66, top = 26, height = top + rows.length * H + (rows.at(-1).at ? 8 : 4);
  let out = `<text x="${X(0)}" y="15" font-size="12">過去</text><text x="${X(50)}" y="15" font-size="13" font-weight="700" text-anchor="middle" style="fill:var(--now)">今</text><text x="${X(100)}" y="15" font-size="12" text-anchor="end">未来</text>`;
  rows.forEach((r, i) => {
    const y = top + i * H + 42;
    // 「今」の線は行ごとに引く（ラベルの文字と重ねない）
    out += `<text x="${X(0)}" y="${y - 20}" font-size="13" font-weight="700">${esc(r.label)}</text>`;
    out += `<line x1="${X(0)}" y1="${y}" x2="${X(100)}" y2="${y}" stroke="var(--edge)" stroke-width="1.5"/><path d="M${X(100) - 6} ${y - 4}L${X(100)} ${y}L${X(100) - 6} ${y + 4}" fill="none" stroke="var(--edge)" stroke-width="1.5"/>`;
    out += `<line x1="${X(50)}" y1="${y - 15}" x2="${X(50)}" y2="${y + 15}" stroke="var(--now)" stroke-width="2" stroke-dasharray="4 3"/>`;
    if (r.at) out += `<line x1="${X(r.at[0])}" y1="${y - 13}" x2="${X(r.at[0])}" y2="${y + 13}" stroke="currentColor" stroke-width="2"/><text x="${X(r.at[0])}" y="${y + 25}" font-size="12" text-anchor="middle">${esc(r.at[1])}</text>`;
    if (r.band) out += `<rect x="${X(r.band[0])}" y="${y - 8}" width="${X(r.band[1]) - X(r.band[0])}" height="16" rx="8" fill="var(--accent)" opacity=".85"/>`;
    if (r.bar) {
      const [a, b] = r.bar.map(X), cut = X(r.at && r.at[0] > r.bar[0] ? r.at[0] : 50);
      out += `<rect x="${a}" y="${y - 8}" width="${cut - a}" height="16" fill="var(--accent)" opacity=".85"/><rect x="${cut}" y="${y - 7}" width="${b - cut}" height="14" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    }
    if (r.arrow) {
      const [a, b] = r.arrow.map(X);
      out += `<path d="M${a} ${y}H${b - 8}" stroke="var(--accent)" stroke-width="5"/><path d="M${b - 12} ${y - 8}L${b} ${y}L${b - 12} ${y + 8}Z" fill="var(--accent)"/>`;
    }
    for (const d of r.dots || []) out += `<circle cx="${X(d)}" cy="${y}" r="7" fill="var(--accent)"/>`;
    for (const d of r.open || []) out += `<circle cx="${X(d)}" cy="${y}" r="7" fill="var(--surface)" stroke="var(--accent)" stroke-width="2"/>`;
    for (const d of r.now || []) out += `<rect x="${X(d) - 6}" y="${y - 6}" width="12" height="12" transform="rotate(45 ${X(d)} ${y})" fill="var(--now)"/>`;
  });
  return `<svg viewBox="0 0 360 ${height}" role="img" aria-label="${esc(alt)}">${out}</svg>`;
}

// 「する側 → される側」の図。rows: [見出し, する側, される側, 主語になるのはどちらか("a" か "b"), 動詞]
export function roles(rows, alt) {
  const H = 92;
  const box = (x, y, text, on) => `<rect x="${x}" y="${y}" width="112" height="40" rx="8" fill="${on ? "var(--accent)" : "var(--surface)"}" stroke="var(--accent)" stroke-width="1.5"/><text x="${x + 56}" y="${y + 25}" font-size="14" font-weight="700" text-anchor="middle" style="fill:${on ? "#fff" : "var(--text)"}">${esc(text)}</text>`;
  const out = rows.map(([label, a, b, who, verb], i) => {
    const y = i * H + 26;
    return `<text x="8" y="${y - 9}" font-size="13" font-weight="700">${esc(label)}</text>${box(8, y, a, who === "a")}${box(240, y, b, who === "b")}<path d="M128 ${y + 20}H224" stroke="var(--now)" stroke-width="3"/><path d="M220 ${y + 13}L232 ${y + 20}L220 ${y + 27}Z" fill="var(--now)"/><text x="178" y="${y + 12}" font-size="12" text-anchor="middle">${esc(verb)}</text>`;
  }).join("");
  return `<svg viewBox="0 0 360 ${rows.length * H - 18}" role="img" aria-label="${esc(alt)}">${out}</svg>`;
}

// 確かさなどの度合いを、棒の長さで比べる図。rows: [英語, 長さ 0〜100, 日本語]
export function scale(rows, alt) {
  const H = 34;
  const out = rows.map(([label, n, text], i) => {
    const y = i * H + 8;
    return `<text x="102" y="${y + 16}" font-size="14" font-weight="700" text-anchor="end">${esc(label)}</text><rect x="110" y="${y + 3}" width="116" height="16" rx="3" fill="none" stroke="var(--edge)"/><rect x="110" y="${y + 3}" width="${n * 1.16}" height="16" rx="3" fill="var(--accent)" opacity=".85"/><text x="234" y="${y + 16}" font-size="12.5">${esc(text)}</text>`;
  }).join("");
  return `<svg viewBox="0 0 360 ${rows.length * H + 8}" role="img" aria-label="${esc(alt)}">${out}</svg>`;
}
