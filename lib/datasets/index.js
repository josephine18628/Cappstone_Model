// Search and look up datasets across sources. Ids look like "zenodo:12704052" or "worldbank:WB_WDI/WB_WDI_SH_MLR_INCD_P3".
import { DATASET_SOURCES, worldbank, worldbankAreas } from "./sources.js";
import { imf, KEY_PATTERN as IMF_KEY } from "./imf.js";
import { KEY_PATTERN as GHANA_KEY } from "./ghana.js";
import { cacheKey, yearFrom } from "../papers/util.js";

const KEY_PATTERNS = {
  worldbank: /^[A-Z0-9_]+\/[A-Z0-9_]+$/i,
  imf: IMF_KEY,
  ghana: GHANA_KEY,
  kaggle: /^[\w.-]+\/[\w.-]+$/,
  huggingface: /^[\w.-]+\/[\w.-]+$/,
  zenodo: /^\d+$/,
  dataverse: /^10\.\d+\/\S+$/,
  figshare: /^\d+$/,
  datacite: /^10\.\d+\/\S+$/,
  datagov: /^[a-z0-9-_]+$/i,
};

export function parseDatasetId(id) {
  const m = String(id || "").match(/^(\w+):(.+)$/);
  if (!m || !KEY_PATTERNS[m[1]] || !KEY_PATTERNS[m[1]].test(m[2])) return null;
  return { source: m[1], key: m[2] };
}

export const isDatasetId = (id) => !!parseDatasetId(id);

function finish(source, d) {
  return {
    ...d,
    kind: "dataset",
    id: `${source}:${d.key}`,
    source,
    sourceLabel: DATASET_SOURCES[source].label,
    year: d.year || yearFrom(d.date),
  };
}

function summarize(d) {
  const { files, links, methodology, limitation, ...rest } = d;
  if (rest.description && rest.description.length > 400) rest.description = rest.description.slice(0, 400).replace(/\s+\S*$/, "") + "…";
  return rest;
}

export async function searchDatasets(query, wanted, env, perSource = 8) {
  const names = wanted.length ? wanted.filter((s) => DATASET_SOURCES[s]) : Object.keys(DATASET_SOURCES);
  const timings = {};
  const settled = await Promise.allSettled(names.map((name) => {
    const started = Date.now();
    return DATASET_SOURCES[name].search(query, perSource, env).finally(() => (timings[name] = Date.now() - started));
  }));

  const status = {};
  const lists = [];
  settled.forEach((r, i) => {
    const name = names[i];
    if (r.status === "rejected") {
      const reason = r.reason || {};
      status[name] = { ok: false, error: reason.status === 429 ? "busy" : reason.name === "TimeoutError" ? "slow" : "unavailable", ms: timings[name] };
      return;
    }
    status[name] = { ok: true, count: r.value.length, ms: timings[name] };
    lists.push(r.value.filter((d) => d.title).map((d) => finish(name, d)));
  });

  // Interleave sources by rank; DataCite repeats Zenodo, Figshare and Dataverse DOIs, so keep the first copy
  const seen = new Set();
  const results = [];
  for (let rank = 0; lists.some((l) => l[rank]); rank++) {
    for (const list of lists) {
      const d = list[rank];
      if (!d) continue;
      const dedupe = d.doi ? `doi:${d.doi}` : d.id;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      results.push(summarize(d));
    }
  }
  return { results, status, labels: Object.fromEntries(Object.entries(DATASET_SOURCES).map(([k, v]) => [k, v.label])) };
}

export async function resolveDataset(parsed, env) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = cacheKey(`dataset:v3:${parsed.source}:${parsed.key}`);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit.json();
  }
  const d = await DATASET_SOURCES[parsed.source].get(parsed.key, env);
  if (!d || !d.title) return null;
  const dataset = finish(parsed.source, d);
  if (cache) await cache.put(key, new Response(JSON.stringify(dataset), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=21600" } }));
  return dataset;
}

export { worldbankAreas };
export const worldbankSeries = (key, area) => worldbank.series(key, area);

// Yearly values for one country or region, from any source that has them (World Bank, IMF)
const SERIES = { worldbank, imf };
export const hasSeries = (parsed) => Boolean(parsed && SERIES[parsed.source] && (parsed.source !== "imf" || parsed.key.startsWith("WEO/")));
export const datasetSeries = (parsed, area) => SERIES[parsed.source].series(parsed.key, area);
