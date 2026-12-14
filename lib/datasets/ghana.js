// Ghana Open Data Initiative (https://data.gov.gh): national datasets from the Ghana Statistical Service, the
// financial, health, energy, roads, education and agriculture sectors, and more. Searched in a saved copy of the
// portal's catalogue (see scripts/ghana-catalog.mjs); files download from data.gov.gh. Key: the dataset's slug.
import catalog from "./ghana-catalog.js";
import { rank } from "./match.js";

export const KEY_PATTERN = /^[a-z0-9-]+$/;

function dataset(d) {
  return {
    key: d.key,
    title: d.title,
    description: d.description,
    publisher: d.publisher,
    date: d.date,
    license: d.license,
    keywords: [...d.keywords, ...d.themes].filter((k, i, a) => k && a.indexOf(k) === i).slice(0, 10),
    formats: [...new Set(d.files.map((f) => f.format).filter(Boolean))].slice(0, 6),
    url: `https://data.gov.gh/dataset/${d.key}`,
    files: d.files.map((f) => ({ name: f.format ? `${f.name} (${f.format})` : f.name, size: null, url: f.url })),
    country: "Ghana",
    // How many of its files Kowari has as clean tables to chart (src/data/ghana/<key>.json)
    preview: d.preview || 0,
  };
}

export const ghana = {
  label: "Ghana Open Data",
  async search(q, limit) {
    return rank(catalog, q, { title: (d) => d.title, text: (d) => `${d.description} ${d.keywords.join(" ")} ${d.themes.join(" ")} ${d.publisher}`, limit }).map(dataset);
  },
  async get(key) {
    const d = KEY_PATTERN.test(key) && catalog.find((x) => x.key === key);
    return d ? dataset(d) : null;
  },
};
