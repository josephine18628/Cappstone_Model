// Keyword search over a catalogue held in memory (IMF indicators and datasets, the Ghana Open Data catalogue).
// Every query word must start a word in the item (title words count three times as much as the description);
// if nothing has them all, items with most of them are returned instead.
const STOP = new Set(["the", "and", "for", "with", "from", "into", "data", "dataset", "datasets", "of", "in", "on", "to", "a", "an", "by", "per"]);

export function queryWords(q) {
  return [...new Set(String(q || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/[\s-]+/).filter((w) => w.length > 1 && !STOP.has(w)))].slice(0, 8);
}

// Stems so "prices" finds "price" and "rates" finds "rate"
const stem = (w) => (w.length > 4 ? w.replace(/(ies|es|s)$/, "") : w);
// Lowercase words separated by single spaces, with a space at each end, so " rate" only matches a word start
const words = (s) => ` ${String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

export function rank(items, q, { title = (x) => x.title, text = (x) => x.description || "", limit = 10 } = {}) {
  const wanted = queryWords(q).map(stem);
  if (!wanted.length) return [];
  const scored = items.map((item) => {
    const t = words(title(item));
    const d = words(text(item));
    let score = 0;
    let hits = 0;
    for (const w of wanted) {
      const inTitle = t.includes(` ${w}`);
      const inText = d.includes(` ${w}`);
      if (inTitle || inText) hits++;
      score += (inTitle ? 3 : 0) + (inText ? 1 : 0);
    }
    return { item, score, hits };
  }).filter((s) => s.hits);
  const all = scored.filter((s) => s.hits === wanted.length);
  // Nothing has every word: settle for most of them (never just one of several)
  const pool = all.length ? all : scored.filter((s) => s.hits >= Math.max(1, Math.ceil(wanted.length * 0.6)) && (wanted.length < 2 || s.hits > 1));
  return pool.sort((a, b) => b.hits - a.hits || b.score - a.score).slice(0, limit).map((s) => s.item);
}
