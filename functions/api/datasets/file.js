// A dataset's CSV or Excel file, fetched here so the spreadsheet editor can open it (the sources' sites don't
// allow browsers to download their files from another site). Only files the dataset itself lists are fetched,
// so this can't be used to fetch anything else, and files are limited in size.
import { json } from "../../../lib/auth.js";
import { parseDatasetId, resolveDataset } from "../../../lib/datasets/index.js";
import { LIMITS, retryAfter, recordAttempt } from "../../../lib/ratelimit.js";

export const MAX_FILE_BYTES = 30 * 1024 * 1024;
export const SHEET_FILE = /\.(csv|tsv|xlsx|xls)(\?|#|$)|\((csv|tsv|xlsx|xls)\)$/i;

// The files of a dataset that open as spreadsheets: [{ name, url }]
export function sheetFiles(dataset) {
  const out = [];
  for (const f of dataset.files || []) {
    if (!f.url || !/^https?:\/\//i.test(f.url)) continue;
    if (SHEET_FILE.test(f.name || "") || SHEET_FILE.test(f.url)) out.push({ name: f.name, url: f.url });
  }
  const links = dataset.links || {};
  if (links.csv) out.push({ name: `${dataset.title || "Data"} (CSV)`, url: links.csv });
  if (links.excel) out.push({ name: `${dataset.title || "Data"} (Excel)`, url: links.excel });
  return out;
}

export async function onRequestGet({ request, env, data }) {
  const params = new URL(request.url).searchParams;
  const parsed = parseDatasetId(params.get("id"));
  const want = params.get("url") || "";
  if (!parsed || !want) return json({ error: "Pick a dataset file." }, 400);
  const wait = await retryAfter(env, LIMITS.datasetFile, data.user.id);
  if (wait) return json({ error: `You've opened a lot of files in the last hour. Try again in ${Math.ceil(wait / 60)} min.` }, 429);

  let dataset;
  try { dataset = await resolveDataset(parsed, env); } catch { return json({ error: "The dataset's source didn't respond." }, 502); }
  if (!dataset) return json({ error: "We couldn't find this dataset." }, 404);
  const file = sheetFiles(dataset).find((f) => f.url === want);
  if (!file) return json({ error: "That file isn't one of this dataset's spreadsheet files." }, 404);
  await recordAttempt(env, LIMITS.datasetFile, data.user.id);

  let res;
  try {
    res = await fetch(file.url, { redirect: "follow", headers: { "User-Agent": "Kowari (+https://kowari.visiostudioworks.com)" }, signal: AbortSignal.timeout(30000) });
  } catch {
    return json({ error: "The file's site didn't respond." }, 502);
  }
  if (!res.ok) return json({ error: `The file's site answered ${res.status}: the file may have moved.` }, 502);
  const type = (res.headers.get("Content-Type") || "").toLowerCase();
  if (type.includes("text/html")) return json({ error: "The link leads to a web page, not the file itself. Open it on the source's site." }, 502);
  const declared = Number(res.headers.get("Content-Length") || 0);
  if (declared > MAX_FILE_BYTES) return json({ error: `The file is ${Math.round(declared / 1048576)} MB; files up to ${MAX_FILE_BYTES / 1048576} MB open in the spreadsheet editor.` }, 413);
  // Read with a cap, in case the size wasn't declared
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_FILE_BYTES) { reader.cancel().catch(() => {}); return json({ error: `The file is over ${MAX_FILE_BYTES / 1048576} MB, too large to open in the spreadsheet editor.` }, 413); }
    parts.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { body.set(p, at); at += p.byteLength; }
  // .xlsx files start with PK (a zip), .xls files with the OLE signature; anything else is read as text (CSV)
  const isXlsx = body[0] === 0x50 && body[1] === 0x4b;
  const isXls = body[0] === 0xd0 && body[1] === 0xcf && body[2] === 0x11 && body[3] === 0xe0;
  const base = String(file.name || "data").replace(/\s*\((csv|tsv|xlsx|xls|excel)\)\s*$/i, "").replace(/\.(csv|tsv|xlsx|xls)$/i, "").trim() || "data";
  const name = `${base}.${isXlsx ? "xlsx" : isXls ? "xls" : /\.tsv(\?|$)|\(tsv\)/i.test(file.name + file.url) ? "tsv" : "csv"}`;
  return new Response(body, {
    headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(name), "Cache-Control": "private, no-store" },
  });
}
