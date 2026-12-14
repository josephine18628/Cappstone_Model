// IMF data (https://data.imf.org), through the IMF's public SDMX 3.0 API (no key).
//  - World Economic Outlook indicators (GDP, inflation, unemployment, debt, trade…): yearly values for
//    every country, charted like World Bank indicators. Key: "WEO/<indicator>", e.g. "WEO/NGDP_RPCH".
//  - The IMF's current datasets (CPI, balance of payments, government finance, financial soundness…), with
//    their descriptions and a link to the IMF data portal. Key: "<agency>:<dataflow>", e.g. "IMF.STA:CPI".
import { getJson } from "../papers/util.js";
import { plainText } from "./text.js";
import { rank } from "./match.js";

const IMF = "https://api.imf.org/external/sdmx/3.0";
const STRUCTURE = "application/vnd.sdmx.structure+json;version=2.0.0";
const DATA = "application/vnd.sdmx.data+json;version=2.0.0";
const LICENSE = "IMF terms of use (free to reuse with attribution)";

export const KEY_PATTERN = /^(WEO\/[A-Z0-9_]+|IMF(\.[A-Z]+)?:[A-Z0-9_]+)$/;

async function weoIndicators() {
  const data = await getJson(`${IMF}/structure/codelist/IMF.RES/CL_WEO_INDICATOR/+`, { ttl: 604800, timeout: 12000, accept: STRUCTURE });
  return (data.data.codelists[0]?.codes || []).map((c) => ({ id: c.id, name: c.name || c.names?.en || c.id, description: c.description || c.descriptions?.en || "" }));
}

// Current datasets only: dated snapshots ("…_2026_APR_VINTAGE") repeat them
async function dataflows() {
  const data = await getJson(`${IMF}/structure/dataflow/*/*/+`, { ttl: 86400, timeout: 12000, accept: STRUCTURE });
  return (data.data.dataflows || [])
    .filter((f) => !/VINTAGE/i.test(f.id) && /^IMF/.test(f.agencyID))
    .map((f) => ({ agency: f.agencyID, id: f.id, name: f.name || f.names?.en || f.id, description: f.description || f.descriptions?.en || "" }));
}

// "Gross domestic product (GDP), Current prices, US dollar" → "US dollar"; "…, percent change" → "Percent change"
function unitOf(name) {
  const parts = String(name).split(",").map((s) => s.trim());
  if (parts.length < 2) return /rate|percent/i.test(name) ? "Percent" : "";
  const last = parts[parts.length - 1];
  return last.charAt(0).toUpperCase() + last.slice(1);
}

function indicatorDataset(c) {
  return {
    key: `WEO/${c.id}`,
    title: c.name,
    description: plainText(c.description, 6000),
    publisher: "International Monetary Fund, World Economic Outlook",
    date: "",
    license: LICENSE,
    unit: unitOf(c.name),
    periodicity: "Annual",
    database: "World Economic Outlook (WEO)",
    url: `https://www.imf.org/external/datamapper/${encodeURIComponent(c.id)}`,
    formats: ["CSV", "Excel", "SDMX"],
    hasSeries: true,
  };
}

function flowDataset(f) {
  return {
    key: `${f.agency}:${f.id}`,
    title: f.name,
    description: plainText(f.description, 6000),
    publisher: "International Monetary Fund",
    date: "",
    license: LICENSE,
    database: f.name,
    url: `https://data.imf.org/en/datasets/${encodeURIComponent(`${f.agency}:${f.id}`)}`,
    formats: ["CSV", "Excel", "SDMX"],
    hasSeries: false,
  };
}

// Everyday words for what the IMF names formally: "inflation" is the CPI's percent change, and so on
const ALIASES = [
  [/\binflation\b/, "consumer price index percent change"],
  [/\b(economic|gdp) growth\b|\bgrowth rate\b/, "gross domestic product constant prices percent change"],
  [/\bgdp per (capita|person)\b|\bincome per (capita|person)\b/, "gross domestic product per capita"],
  [/\b(public|national|government) debt\b/, "gross debt general government percent"],
  [/\bjobless|\bunemployment\b/, "unemployment rate"],
  [/\btrade balance\b|\bcurrent account\b/, "current account balance"],
  [/\bexports?\b/, "exports of goods and services"],
  [/\bimports?\b/, "imports of goods and services"],
];

export const imf = {
  label: "IMF",
  async search(q, limit) {
    const [indicators, flows] = await Promise.all([weoIndicators(), dataflows().catch(() => [])]);
    // Indicators first: they come with values to chart (the formal name for everyday words leads)
    const lower = String(q).toLowerCase();
    const aliased = ALIASES.filter(([re]) => re.test(lower)).flatMap(([, formal]) => rank(indicators, formal, { title: (c) => c.name, text: () => "", limit: 2 }));
    const a = [...new Set([...aliased, ...rank(indicators, q, { title: (c) => c.name, text: (c) => c.description, limit })])];
    const formal = ALIASES.filter(([re]) => re.test(lower)).map(([, phrase]) => phrase);
    const b = [...new Set([...formal.flatMap((phrase) => rank(flows, phrase, { title: (f) => f.name, text: () => "", limit: 2 })), ...rank(flows, q, { title: (f) => f.name, text: (f) => f.description, limit })])];
    return [...a.map(indicatorDataset), ...b.map(flowDataset)].slice(0, limit);
  },
  async get(key) {
    if (!KEY_PATTERN.test(key)) return null;
    if (key.startsWith("WEO/")) {
      const c = (await weoIndicators()).find((x) => x.id === key.slice(4));
      return c ? indicatorDataset(c) : null;
    }
    const [agency, id] = key.split(":");
    const f = (await dataflows()).find((x) => x.agency === agency && x.id === id);
    return f ? flowDataset(f) : null;
  },
  // Yearly values of a WEO indicator for a country (ISO3) or the world (WLD). WEO also holds projections
  // for coming years; only years up to this one are returned.
  async series(key, area) {
    if (!key.startsWith("WEO/")) return [];
    const code = area === "WLD" ? "G001" : area;
    if (!/^[A-Z0-9]{3,5}$/.test(code)) return [];
    let data;
    try {
      data = await getJson(`${IMF}/data/dataflow/IMF.RES/WEO/+/${code}.${key.slice(4)}.A?dimensionAtObservation=TIME_PERIOD`, { ttl: 86400, timeout: 10000, accept: DATA });
    } catch (err) {
      if (err.status === 404) return []; // no values for that country
      throw err;
    }
    const years = data.data.structures?.[0]?.dimensions?.observation?.[0]?.values || [];
    const series = Object.values(data.data.dataSets?.[0]?.series || {})[0];
    if (!series) return [];
    const thisYear = new Date().getFullYear();
    const points = [];
    for (const [i, obs] of Object.entries(series.observations || {})) {
      const year = Number(years[Number(i)]?.value);
      const raw = obs[0];
      // Missing values come as null or "" (Number() would turn them into 0)
      if (raw === null || raw === undefined || raw === "" || !Number.isFinite(Number(raw))) continue;
      if (Number.isFinite(year) && year <= thisYear) points.push([year, Number(raw)]);
    }
    return points.sort((a, b) => a[0] - b[0]);
  },
};
