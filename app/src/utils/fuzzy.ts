/**
 * Subsequence fuzzy match. Returns a score (higher is better) or null when
 * `query` is not a subsequence of `text`. Consecutive matches, word starts and
 * prefix matches score higher.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx >= 0) return 1000 - idx * 2 - (t.length - q.length) * 0.1;

  let score = 0, ti = 0, prev = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, ti);
    if (found < 0) return null;
    const wordStart = found === 0 || /[\s,=._-]/.test(t[found - 1]);
    score += (found === prev + 1 ? 15 : 1) + (wordStart ? 10 : 0);
    prev = found;
    ti = found + 1;
  }
  return score - t.length * 0.1;
}
