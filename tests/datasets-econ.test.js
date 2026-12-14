import { test } from "node:test";
import assert from "node:assert/strict";
import { rank, queryWords } from "../lib/datasets/match.js";
import { imf } from "../lib/datasets/imf.js";
import { ghana } from "../lib/datasets/ghana.js";
import { parseDatasetId, hasSeries } from "../lib/datasets/index.js";
import { planSystem, synthSystem, AGENT_TOOLS } from "../lib/ideas/prompts.js";
import { Corpus, synthUser } from "../lib/ideas/agent.js";

// Canned IMF SDMX responses, so the tests don't need the network
const INDICATORS = { data: { codelists: [{ codes: [
  { id: "PCPIPCH", name: "All Items, Consumer price index (CPI), Period average, percent change", description: "Annual percentage change of the CPI." },
  { id: "NGDP_RPCH", name: "Gross domestic product (GDP), Constant prices, Percent change", description: "Real GDP growth." },
  { id: "LUR", name: "Unemployment rate", description: "The percentage of the labor force that is unemployed." },
] }] } };
const FLOWS = { data: { dataflows: [
  { agencyID: "IMF.STA", id: "CPI", name: "Consumer Price Index (CPI)", description: "National consumer price indexes by economy." },
  { agencyID: "IMF.STA", id: "CPI_2026_APR_VINTAGE", name: "Consumer Price Index (CPI) 2026 April", description: "Snapshot." },
] } };
const year = new Date().getFullYear();
const SERIES = { data: {
  structures: [{ dimensions: { observation: [{ values: [{ value: String(year - 2) }, { value: String(year - 1) }, { value: String(year) }, { value: String(year + 1) }] }] } }],
  dataSets: [{ series: { "0:0:0": { observations: { 0: ["21.1"], 1: [null], 2: ["4.8"], 3: ["4.0"] } } } }],
} };

function withImf(fn) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const body = /CL_WEO_INDICATOR/.test(url) ? INDICATORS : /structure\/dataflow/.test(url) ? FLOWS : /\/data\/dataflow\/IMF\.RES\/WEO\/\+\/GHA\./.test(url) ? SERIES : null;
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("{}", { status: 404 });
  };
  return fn(asked).finally(() => { globalThis.fetch = real; });
}

test("matching needs every word at a word start, and doesn't settle for one word of several", () => {
  const items = [{ title: "Unemployment rate" }, { title: "Generated revenue" }, { title: "Youth unemployment, female" }];
  assert.deepEqual(rank(items, "unemployment rates").map((x) => x.title), ["Unemployment rate"]);
  assert.deepEqual(rank(items, "rate").map((x) => x.title), ["Unemployment rate"], "'rate' doesn't match inside 'generated'");
  assert.deepEqual(queryWords("The data for inflation"), ["inflation"]);
});

test("IMF: indicators (with everyday words) and current datasets; figures up to this year", async () => withImf(async (asked) => {
  const found = await imf.search("inflation", 5);
  assert.equal(found[0].key, "WEO/PCPIPCH", "'inflation' finds the CPI percent change");
  assert.equal(found[0].hasSeries, true);
  assert.ok(found.some((d) => d.key === "IMF.STA:CPI"));
  assert.ok(!found.some((d) => /VINTAGE/.test(d.key)), "dated snapshots are left out");
  assert.equal((await imf.search("economic growth", 3))[0].key, "WEO/NGDP_RPCH");
  assert.equal((await imf.get("IMF.STA:CPI")).url, "https://data.imf.org/en/datasets/IMF.STA%3ACPI");
  const points = await imf.series("WEO/PCPIPCH", "GHA");
  assert.deepEqual(points, [[year - 2, 21.1], [year, 4.8]], "missing values skipped, projections dropped");
  assert.deepEqual(await imf.series("WEO/PCPIPCH", "TGO"), [], "no figures for that country");
  await imf.series("WEO/PCPIPCH", "WLD").catch(() => {});
  assert.ok(asked.some((u) => /\/G001\.PCPIPCH\.A/.test(u)), "the world is G001 in the WEO");
  assert.ok(hasSeries(parseDatasetId("imf:WEO/LUR")) && !hasSeries(parseDatasetId("imf:IMF.STA:CPI")));
}));

test("Ghana Open Data: searched in the saved catalogue, files on data.gov.gh", async () => {
  const found = await ghana.search("road accidents", 5);
  assert.ok(found.length >= 2);
  assert.ok(found.every((d) => /\broad/i.test(`${d.title} ${d.description} ${d.keywords.join(" ")}`) && /\baccident/i.test(`${d.title} ${d.description} ${d.keywords.join(" ")}`)));
  const d = await ghana.get(found[0].key);
  assert.equal(d.url, `https://data.gov.gh/dataset/${found[0].key}`);
  assert.ok(d.files.length && d.files.every((f) => f.url.startsWith("https://data.gov.gh/")));
  assert.equal(await ghana.get("../etc"), null);
  assert.ok(parseDatasetId(`ghana:${found[0].key}`));
});

test("ideas: the planner and writer know about indicators and use them for the student's context", () => {
  const plan = planSystem({ tracks: ["applied"], feedback: "" });
  assert.match(plan, /IMF World Economic Outlook/);
  assert.match(plan, /Ghana's national open data/);
  assert.match(synthSystem({ track: "thesis", count: 2 }), /\[yearly figures by country\]/);
  assert.match(AGENT_TOOLS.find((t) => (t.function || t).name === "search_datasets").function?.description || AGENT_TOOLS.find((t) => t.name === "search_datasets").description, /IMF/);
  const corpus = new Corpus();
  corpus.addDataset({ id: "imf:WEO/PCPIPCH", title: "Consumer price index, percent change", sourceLabel: "IMF", hasSeries: true, unit: "Percent change" });
  corpus.addDataset({ id: "ghana:health-facilities-ghana", title: "Health Facilities in Ghana", sourceLabel: "Ghana Open Data" });
  const prompt = synthUser({ corpus, studentBrief: "Ghana", gaps: [], feedback: "", avoid: [], focus: null });
  assert.match(prompt, /D1 Consumer price index, percent change \(IMF\) \[yearly figures by country\]/);
  assert.doesNotMatch(prompt, /Health Facilities in Ghana \(Ghana Open Data\) \[yearly/);
});

import { tableFromCsv, toNumber, decodeText } from "../lib/datasets/table.js";

test("numbers as government spreadsheets write them", () => {
  assert.equal(toNumber(" 21,293.74 "), 21293.74);
  assert.equal(toNumber("30.25%"), 30.25);
  assert.equal(toNumber("(1,200)"), -1200);
  assert.equal(toNumber("GH¢ 5,000"), 5000);
  assert.equal(toNumber("-"), null);
  assert.equal(toNumber("n/a"), null);
  assert.equal(toNumber("Accra"), undefined);
});

test("tables: title rows, years across with a qualifier row, trailing empty columns", () => {
  const csv = [
    "Balance of Payments  ,,,,,,,",
    "(In million dollars unless otherwise stated),,,,,,,",
    ",2008,2009,2010,2011,,,",
    ",,,,Proj.,,,",
    "Exports,\" 5,269.7 \",\" 5,839.7 \",\"7,960.1\",\"9,000\",,,",
    "Imports,\"10,268.5\",\"8,046.3\",\"10,922.1\",-,,,",
    ",,,,,,,",
    "Source: Bank of Ghana,,,,,,,",
  ].join("\n");
  const t = tableFromCsv(csv);
  assert.equal(t.shape, "years-across");
  assert.equal(t.title, "Balance of Payments");
  assert.deepEqual(t.notes, ["(In million dollars unless otherwise stated)"]);
  assert.deepEqual(t.columns.map((c) => c.name), ["Item", "2008", "2009", "2010", "2011 Proj."]);
  assert.deepEqual(t.columns.slice(1).map((c) => c.year), [2008, 2009, 2010, 2011]);
  assert.deepEqual(t.rows[1], ["Imports", 10268.5, 8046.3, 10922.1, null]);
});

test("tables: years down, categories with repeated labels, row numbers and year columns left out", () => {
  const down = tableFromCsv("Trend in road accidents\nYear,Accidents,Fatal\n1991,2835,90\n1992,2901,95\n1993,3010,99\n");
  assert.equal(down.shape, "years-down");
  assert.deepEqual(down.columns.map((c) => c.name), ["Year", "Accidents", "Fatal"]);

  const cities = tableFromCsv("No.,City,Measure,Year,Count\n1,Accra,Accidents,2011,234\n2,Accra,Casualties,2011,257\n3,Kumasi,Accidents,2011,78\n4,Kumasi,Casualties,2011,85\n");
  assert.equal(cities.shape, "categories");
  assert.deepEqual(cities.columns.map((c) => c.name), ["City", "Count"], "row numbers and the Year column aren't values");
  assert.deepEqual(cities.rows.map((r) => r[0]), ["Accra · Accidents", "Accra · Casualties", "Kumasi · Accidents", "Kumasi · Casualties"]);

  const headerInBody = tableFromCsv("2013 Budget,,,\nITEM,,,\n,2011,2012,2013\nAgriculture,5415,6320,8875\nIndustry,7000,7400,8100\nServices,9000,9900,11000\n");
  assert.equal(headerInBody.shape, "years-across");
  assert.deepEqual(headerInBody.columns.map((c) => c.year).filter(Boolean), [2011, 2012, 2013]);

  assert.equal(tableFromCsv("Just a title\nNo numbers here\n"), null);
});

test("text in Windows-1252 (Excel's default) is read correctly", () => {
  assert.equal(decodeText(new Uint8Array([0x47, 0x48, 0xa2, 0x20, 0x35])), "GH¢ 5");
  assert.equal(decodeText(new TextEncoder().encode("GH₵ 5")), "GH₵ 5");
});
