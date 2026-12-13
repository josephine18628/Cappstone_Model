// Dataset sources. Each exposes search(query, limit, env) and get(key, env), returning the same shape.
import { getJson, getText, stripTags, clean, normalizeDoi, yearFrom, encodePath, CONTACT_EMAIL } from "../papers/util.js";

// Markdown / HTML descriptions to readable plain text, keeping paragraph breaks
export function plainText(s, max = 6000) {
  if (!s) return "";
  let t = String(s)
    .replace(/^---[\s\S]*?\n---\s*/, "") // YAML front matter on dataset cards
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links keep their text
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/[*_`]{1,3}/g, "")
    .replace(/&(gt|lt|amp|quot|#39|nbsp);/g, (m, e) => ({ gt: ">", lt: "<", amp: "&", quot: '"', "#39": "'", nbsp: " " })[e]);
  t = t.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + "…" : t;
}

const UA = { "User-Agent": `Kowari/1.0 (https://kowari.visiostudioworks.com; mailto:${CONTACT_EMAIL})` };

// ---------- World Bank Data360: indicators with yearly values per country ----------
const WB_API = "https://data360api.worldbank.org/data360";

function wbNormalize(doc) {
  const s = doc.series_description || {};
  const database = s.database_id || "";
  return {
    key: `${database}/${s.idno}`,
    title: clean(s.name),
    description: plainText(s.definition_long || s.definition_short, 6000),
    publisher: (doc.metadata_information?.producers || []).map((p) => p.name).filter(Boolean).join(", ") || "World Bank",
    date: s.date_last_update || doc.metadata_information?.version_statement?.version_date || "",
    license: "CC BY 4.0",
    unit: clean(s.measurement_unit),
    periodicity: clean(s.periodicity),
    database: clean(s.database_name || database),
    url: `https://data360.worldbank.org/en/indicator/${encodeURIComponent(s.idno || "")}`,
    downloads: null,
    formats: ["CSV", "Excel", "JSON"],
    links: { csv: s.csv_link || "", excel: s.excel_link || "", json: s.json_link || "" },
    methodology: plainText(s.methodology || s.statistical_concept, 3000),
    limitation: plainText(s.limitation, 2000),
    source: plainText(s.sources_note, 1000),
    hasSeries: true,
  };
}

async function wbQuery(body, ttl) {
  const res = await fetch(`${WB_API}/searchv2`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...UA },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    cf: { cacheTtl: ttl, cacheEverything: true },
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} from Data360`), { status: res.status });
  return (await res.json()).value || [];
}

export const worldbank = {
  label: "World Bank",
  async search(q, limit) {
    const docs = await wbQuery({ search: q, top: limit, filter: "type eq 'indicator'" }, 3600);
    return docs.filter((d) => d.series_description && d.series_description.idno).map(wbNormalize);
  },
  async get(key) {
    const idno = key.split("/").pop();
    if (!/^[A-Z0-9_]+$/i.test(idno)) return null;
    const docs = await wbQuery({ search: "*", top: 1, filter: `series_description/idno eq '${idno}'` }, 86400);
    return docs[0] ? wbNormalize(docs[0]) : null;
  },
  // Yearly values for one country or region code (ISO3, or WLD for the world)
  async series(key, area) {
    const [database, indicator] = key.split("/");
    const url = `${WB_API}/data?DATABASE_ID=${encodeURIComponent(database)}&INDICATOR=${encodeURIComponent(indicator)}&REF_AREA=${encodeURIComponent(area)}&top=1000`;
    const data = await getJson(url, { ttl: 86400, timeout: 9000 });
    // Keep the headline breakdown (all sexes, ages, areas) when several exist
    const rows = (data.value || []).filter((r) => [r.SEX, r.AGE, r.URBANISATION].every((v) => !v || v === "_T" || v === "_Z"));
    const byYear = new Map();
    for (const r of rows) {
      const year = Number(String(r.TIME_PERIOD).slice(0, 4));
      const value = Number(r.OBS_VALUE);
      if (Number.isFinite(year) && r.OBS_VALUE !== null && r.OBS_VALUE !== "" && Number.isFinite(value)) byYear.set(year, value);
    }
    return [...byYear.entries()].sort((a, b) => a[0] - b[0]);
  },
};

// Countries and regions for the World Bank chart
export async function worldbankAreas() {
  const data = await getJson("https://api.worldbank.org/v2/country?format=json&per_page=400", { ttl: 604800 });
  const list = (data[1] || []).map((c) => ({ id: c.id, name: c.name, aggregate: c.region?.value === "Aggregates" }));
  return list.sort((a, b) => (a.id === "WLD" ? -1 : b.id === "WLD" ? 1 : a.aggregate - b.aggregate || a.name.localeCompare(b.name)));
}

// ---------- Kaggle ----------
const KAGGLE_API = "https://www.kaggle.com/api/v1";
const kaggleHeaders = (env) =>
  env.KAGGLE_USERNAME && env.KAGGLE_KEY ? { Authorization: `Basic ${btoa(`${env.KAGGLE_USERNAME}:${env.KAGGLE_KEY}`)}` } : {};

function kaggleNormalize(d) {
  const ref = d.refNullable || d.ref || (d.urlNullable || "").replace("https://www.kaggle.com/datasets/", "");
  return {
    key: ref,
    title: clean(d.titleNullable || d.title),
    description: plainText(d.descriptionNullable || d.subtitleNullable || d.subtitle, 6000),
    publisher: clean(d.ownerNameNullable || d.creatorNameNullable),
    date: (d.lastUpdated || "").slice(0, 10),
    license: clean(d.licenseNameNullable),
    size: d.totalBytesNullable ?? d.totalBytes ?? null,
    downloads: d.downloadCount ?? null,
    likes: d.voteCount ?? null,
    keywords: (d.tags || []).map((t) => t.nameNullable || t.name).filter(Boolean).slice(0, 10),
    url: d.urlNullable || `https://www.kaggle.com/datasets/${ref}`,
    usability: d.usabilityRatingNullable ?? null,
  };
}

export const kaggle = {
  label: "Kaggle",
  async search(q, limit, env) {
    const data = await getJson(`${KAGGLE_API}/datasets/list?search=${encodeURIComponent(q)}&pageSize=${limit}`, { ttl: 3600, headers: kaggleHeaders(env) });
    return data.map(kaggleNormalize).filter((d) => d.key && d.title);
  },
  async get(key, env) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(key)) return null;
    const [view, files] = await Promise.all([
      getJson(`${KAGGLE_API}/datasets/view/${encodePath(key)}`, { ttl: 86400, headers: kaggleHeaders(env) }),
      getJson(`${KAGGLE_API}/datasets/list/${encodePath(key)}`, { ttl: 86400, headers: kaggleHeaders(env) }).catch(() => ({})),
    ]);
    const d = kaggleNormalize({ ...view, refNullable: key });
    // Kaggle downloads need a signed-in Kaggle account, so files link to the dataset page
    d.files = (files.datasetFiles || []).slice(0, 50).map((f) => ({ name: f.nameNullable || f.name, size: f.totalBytesNullable ?? f.totalBytes ?? null, url: `${d.url}?select=${encodeURIComponent(f.nameNullable || f.name)}` }));
    return d;
  },
};

// ---------- Hugging Face datasets ----------
const HF_API = "https://huggingface.co/api/datasets";

function hfNormalize(d) {
  const card = d.cardData || {};
  return {
    key: d.id,
    title: d.id.split("/").pop().replace(/[-_]+/g, " "),
    description: plainText(d.description || card.pretty_name || "", 6000),
    publisher: d.author || d.id.split("/")[0],
    date: (d.lastModified || d.createdAt || "").slice(0, 10),
    license: [].concat(card.license || (d.tags || []).filter((t) => t.startsWith("license:")).map((t) => t.slice(8))).join(", "),
    downloads: d.downloads ?? null,
    likes: d.likes ?? null,
    size: d.usedStorage ?? null,
    keywords: (d.tags || []).filter((t) => !t.includes(":")).slice(0, 10),
    formats: (d.tags || []).filter((t) => t.startsWith("format:")).map((t) => t.slice(7)),
    url: `https://huggingface.co/datasets/${d.id}`,
  };
}

export const huggingface = {
  label: "Hugging Face",
  async search(q, limit) {
    const data = await getJson(`${HF_API}?search=${encodeURIComponent(q)}&limit=${limit}&full=true&sort=downloads`, { ttl: 3600 });
    return data.map(hfNormalize);
  },
  async get(key) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(key)) return null;
    const d = hfNormalize(await getJson(`${HF_API}/${encodePath(key)}`, { ttl: 21600 }));
    const info = await getJson(`${HF_API}/${encodePath(key)}?full=true`, { ttl: 21600 }).catch(() => null);
    // The dataset card (README) is the real description
    const readme = await getText(`https://huggingface.co/datasets/${encodePath(key)}/raw/main/README.md`, { ttl: 21600 }).catch(() => "");
    if (readme) d.description = plainText(readme, 6000);
    d.files = ((info && info.siblings) || []).filter((f) => !/^\.git/.test(f.rfilename)).slice(0, 50)
      .map((f) => ({ name: f.rfilename, size: f.size ?? null, url: `https://huggingface.co/datasets/${key}/blob/main/${encodePath(f.rfilename)}` }));
    return d;
  },
};

// ---------- Zenodo ----------
function zenodoNormalize(r) {
  const m = r.metadata || {};
  return {
    key: String(r.id),
    title: stripTags(m.title),
    description: plainText(m.description, 6000),
    publisher: (m.creators || []).map((c) => c.name).slice(0, 4).join("; "),
    date: m.publication_date || "",
    license: (m.license && (m.license.id || m.license.title)) || "",
    doi: normalizeDoi(r.doi || m.doi),
    downloads: r.stats?.downloads ?? null,
    keywords: (m.keywords || []).slice(0, 10),
    size: (r.files || []).reduce((n, f) => n + (f.size || 0), 0) || null,
    formats: [...new Set((r.files || []).map((f) => (f.key.split(".").pop() || "").toUpperCase()).filter(Boolean))].slice(0, 6),
    url: `https://zenodo.org/records/${r.id}`,
    files: (r.files || []).slice(0, 50).map((f) => ({ name: f.key, size: f.size, url: f.links?.self })),
  };
}

export const zenodo = {
  label: "Zenodo",
  async search(q, limit) {
    const data = await getJson(`https://zenodo.org/api/records?q=${encodeURIComponent(q)}&type=dataset&size=${limit}`, { ttl: 3600 });
    return data.hits.hits.map(zenodoNormalize);
  },
  async get(key) {
    if (!/^\d+$/.test(key)) return null;
    return zenodoNormalize(await getJson(`https://zenodo.org/api/records/${key}`, { ttl: 86400 }));
  },
};

// ---------- Harvard Dataverse ----------
const DV = "https://dataverse.harvard.edu";

export const dataverse = {
  label: "Harvard Dataverse",
  async search(q, limit) {
    const data = await getJson(`${DV}/api/search?q=${encodeURIComponent(q)}&type=dataset&per_page=${limit}`, { ttl: 3600 });
    return data.data.items.map((i) => ({
      key: normalizeDoi(String(i.global_id || "").replace(/^doi:/, "")),
      title: clean(i.name),
      description: plainText(i.description, 600),
      publisher: (i.authors || []).slice(0, 4).join("; ") || clean(i.name_of_dataverse),
      date: (i.published_at || "").slice(0, 10),
      doi: normalizeDoi(String(i.global_id || "").replace(/^doi:/, "")),
      keywords: (i.keywords || i.subjects || []).slice(0, 10),
      url: i.url,
    })).filter((d) => d.key);
  },
  async get(key) {
    if (!/^10\.\d+\/\S+$/.test(key)) return null;
    const data = await getJson(`${DV}/api/datasets/:persistentId/?persistentId=doi:${encodePath(key)}`, { ttl: 86400 });
    const v = data.data.latestVersion;
    const fields = Object.fromEntries((v.metadataBlocks?.citation?.fields || []).map((f) => [f.typeName, f.value]));
    const text = (val) => (Array.isArray(val) ? val.map((x) => (typeof x === "object" ? Object.values(x).map((y) => y.value).join(" ") : x)).join("\n\n") : val || "");
    return {
      key,
      title: clean(fields.title),
      description: plainText(text(fields.dsDescription), 6000),
      publisher: (fields.author || []).map((a) => a.authorName?.value).filter(Boolean).slice(0, 4).join("; "),
      date: (v.releaseTime || v.createTime || "").slice(0, 10),
      license: v.license?.name || "",
      doi: key,
      keywords: (fields.keyword || []).map((k) => k.keywordValue?.value).filter(Boolean).slice(0, 10),
      url: `${DV}/dataset.xhtml?persistentId=doi:${key}`,
      size: (v.files || []).reduce((n, f) => n + (f.dataFile?.filesize || 0), 0) || null,
      files: (v.files || []).slice(0, 50).map((f) => ({ name: f.dataFile.filename, size: f.dataFile.filesize ?? null, url: `${DV}/api/access/datafile/${f.dataFile.id}` })),
    };
  },
};

// ---------- Figshare ----------
function figshareNormalize(a) {
  return {
    key: String(a.id),
    title: stripTags(a.title),
    description: plainText(a.description, 6000),
    publisher: (a.authors || []).map((x) => x.full_name).slice(0, 4).join("; "),
    date: (a.published_date || "").slice(0, 10),
    license: a.license?.name || "",
    doi: normalizeDoi(a.doi),
    keywords: (a.tags || []).slice(0, 10),
    url: a.url_public_html || `https://figshare.com/articles/dataset/_/${a.id}`,
    size: (a.files || []).reduce((n, f) => n + (f.size || 0), 0) || null,
    files: (a.files || []).slice(0, 50).map((f) => ({ name: f.name, size: f.size, url: f.download_url })),
  };
}

export const figshare = {
  label: "Figshare",
  async search(q, limit) {
    const res = await fetch("https://api.figshare.com/v2/articles/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...UA },
      body: JSON.stringify({ search_for: q, item_type: 3, page_size: limit }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} from Figshare`), { status: res.status });
    return (await res.json()).map(figshareNormalize);
  },
  async get(key) {
    if (!/^\d+$/.test(key)) return null;
    return figshareNormalize(await getJson(`https://api.figshare.com/v2/articles/${key}`, { ttl: 86400 }));
  },
};

// ---------- DataCite: dataset DOIs from Dryad, university repositories and more ----------
function dataciteNormalize(d) {
  const a = d.attributes || {};
  return {
    key: normalizeDoi(a.doi || d.id),
    title: stripTags((a.titles || [])[0]?.title),
    description: plainText((a.descriptions || []).find((x) => x.descriptionType === "Abstract" || !x.descriptionType)?.description || (a.descriptions || [])[0]?.description, 6000),
    publisher: typeof a.publisher === "object" ? a.publisher?.name : a.publisher,
    date: String(a.publicationYear || ""),
    year: a.publicationYear || null,
    license: (a.rightsList || []).map((r) => r.rights).filter(Boolean)[0] || "",
    doi: normalizeDoi(a.doi),
    keywords: (a.subjects || []).map((s) => s.subject).filter(Boolean).slice(0, 10),
    formats: (a.formats || []).slice(0, 6),
    downloads: a.downloadCount || null,
    url: a.url || `https://doi.org/${a.doi}`,
  };
}

export const datacite = {
  label: "DataCite",
  async search(q, limit) {
    const data = await getJson(`https://api.datacite.org/dois?query=${encodeURIComponent(q)}&resource-type-id=dataset&page%5Bsize%5D=${limit}`, { ttl: 3600 });
    return data.data.map(dataciteNormalize);
  },
  async get(key) {
    if (!/^10\.\d+\/\S+$/.test(key)) return null;
    return dataciteNormalize((await getJson(`https://api.datacite.org/dois/${encodePath(key)}`, { ttl: 86400 })).data);
  },
};

// ---------- Data.gov (US federal open data) ----------
// The rebuilt catalogue at catalog.data.gov serves JSON search without a key. The older keyed
// gateway (api.gsa.gov, DATA_GOV_API secret) is used as a fallback when the catalogue fails.
const DATAGOV = "https://catalog.data.gov";

// Media types to the names people know
const MEDIA_FORMATS = {
  "text/csv": "CSV", "application/vnd.ms-excel": "XLS", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/json": "JSON", "application/vnd.geo+json": "GeoJSON", "application/geo+json": "GeoJSON", "application/zip": "ZIP",
  "text/plain": "TXT", "text/html": "HTML", "application/pdf": "PDF", "application/xml": "XML", "text/xml": "XML",
  "application/rdf+xml": "RDF", "application/vnd.google-earth.kml+xml": "KML", "application/x-shapefile": "SHP",
};
function formatName(format, mediaType) {
  if (format && format.length <= 12 && !format.includes("/")) return format.toUpperCase() === "GEOJSON" ? "GeoJSON" : format.toUpperCase();
  const type = (mediaType || format || "").toLowerCase().split(";")[0].trim();
  return MEDIA_FORMATS[type] || "";
}

function datagovNormalize(r) {
  const dc = r.dcat || {};
  const landing = typeof dc.landingPage === "string" ? dc.landingPage : dc.landingPage?.accessURL;
  const files = (dc.distribution || []).map((x) => ({
    name: x.title || x.description || (x.downloadURL || x.accessURL || "").split("/").pop() || "Resource",
    format: formatName(x.format, x.mediaType),
    url: x.downloadURL || x.accessURL || "",
  })).filter((f) => /^https?:\/\//.test(f.url));
  return {
    key: r.slug,
    title: clean(r.title || dc.title),
    description: plainText(r.description || dc.description, 6000),
    publisher: clean(r.publisher || r.organization?.title || r.organization?.name),
    date: (dc.modified || r.last_harvested_date || "").slice(0, 10),
    license: typeof dc.license === "string" ? dc.license.replace(/^https?:\/\/(www\.)?/, "") : "",
    keywords: [...new Set([...(r.keyword || []), ...(r.theme || [])])].slice(0, 10),
    formats: [...new Set(files.map((f) => f.format).filter(Boolean))].slice(0, 6),
    url: `${DATAGOV}/dataset/${r.slug}`,
    sourcePage: /^https?:\/\//.test(landing || "") ? landing : "",
    files: files.slice(0, 50).map((f) => ({ name: f.format && !f.name.toLowerCase().includes(f.format.toLowerCase()) ? `${f.name} (${f.format})` : f.name, size: null, url: f.url })),
  };
}

function ckanNormalize(p) {
  return {
    key: p.name,
    title: clean(p.title),
    description: plainText(p.notes, 6000),
    publisher: clean(p.organization?.title),
    date: (p.metadata_modified || "").slice(0, 10),
    license: clean(p.license_title),
    keywords: (p.tags || []).map((t) => t.display_name || t.name).slice(0, 10),
    formats: [...new Set((p.resources || []).map((r) => (r.format || "").toUpperCase()).filter(Boolean))].slice(0, 6),
    url: `${DATAGOV}/dataset/${p.name}`,
    files: (p.resources || []).filter((r) => /^https?:\/\//.test(r.url || "")).slice(0, 50)
      .map((r) => ({ name: r.format ? `${r.name || "Resource"} (${r.format})` : r.name || "Resource", size: r.size ?? null, url: r.url })),
  };
}

const gsa = (path, env) => `https://api.gsa.gov/technology/datagov/v3/action/${path}&api_key=${encodeURIComponent(env.DATA_GOV_API)}`;

export const datagov = {
  label: "Data.gov",
  async search(q, limit, env) {
    try {
      const data = await getJson(`${DATAGOV}/search?q=${encodeURIComponent(q)}&per_page=${limit}`, { ttl: 3600 });
      return (data.results || []).map(datagovNormalize).filter((d) => d.key);
    } catch (err) {
      if (!env.DATA_GOV_API) throw err;
      const data = await getJson(gsa(`package_search?q=${encodeURIComponent(q)}&rows=${limit}`, env), { ttl: 3600 });
      return data.result.results.map(ckanNormalize);
    }
  },
  async get(key, env) {
    if (!/^[a-z0-9-_]+$/i.test(key)) return null;
    try {
      const data = await getJson(`${DATAGOV}/api/dataset/${encodeURIComponent(key)}`, { ttl: 86400 });
      return data.results && data.results[0] ? datagovNormalize(data.results[0]) : null;
    } catch (err) {
      if (!env.DATA_GOV_API) throw err;
      const data = await getJson(gsa(`package_show?id=${encodeURIComponent(key)}`, env), { ttl: 86400 });
      return ckanNormalize(data.result);
    }
  },
};

export const DATASET_SOURCES = { worldbank, kaggle, huggingface, zenodo, dataverse, figshare, datacite, datagov };
