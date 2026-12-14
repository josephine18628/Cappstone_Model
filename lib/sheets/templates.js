// Starting workbooks for new spreadsheets. Each is a list of sheets in the plain shape openWorkbook().loadSheet
// takes: { name, cells: { "r:c": input }, styles, cols: { c: { w } }, freeze, charts, rules, validation }.
// Used by the editor (a new spreadsheet) and by agents (create_spreadsheet).

const HEAD = { b: true, bg: "#eef0ff", bd: { b: "thin #8f86f0" } };
const TITLE = { b: true, fs: 16 };
const MONEY = { nf: '"GH₵"#,##0.00' };
const row = (r, values, style) => {
  const cells = {}, styles = {};
  values.forEach((v, c) => { if (v !== null && v !== undefined && v !== "") cells[`${r}:${c}`] = String(v); if (style) styles[`${r}:${c}`] = style; });
  return { cells, styles };
};
function sheet(name, parts, extra = {}) {
  const out = { name, cells: {}, styles: {}, ...extra };
  for (const p of parts) { Object.assign(out.cells, p.cells || {}); for (const [k, v] of Object.entries(p.styles || {})) out.styles[k] = { ...(out.styles[k] || {}), ...v }; }
  return out;
}
const styleCells = (keys, style) => ({ styles: Object.fromEntries(keys.map((k) => [k, style])) });
const colRange = (c, r1, r2) => Array.from({ length: r2 - r1 + 1 }, (_, i) => `${r1 + i}:${c}`);

// ---------- Budget ----------
function budget() {
  const items = [
    ["Hardware", "Raspberry Pi 5 (8 GB)", 2, 1450],
    ["Hardware", "Sensors and wiring kit", 1, 620],
    ["Software", "Cloud hosting (6 months)", 6, 95],
    ["Software", "Domain name", 1, 180],
    ["Fieldwork", "Transport to survey sites", 8, 60],
    ["Fieldwork", "Participant refreshments", 40, 12],
    ["Printing", "Report printing and binding", 3, 85],
  ];
  const parts = [
    { cells: { "0:0": "Capstone project budget" }, styles: { "0:0": TITLE } },
    row(2, ["Category", "Item", "Quantity", "Unit cost", "Total"], HEAD),
  ];
  items.forEach(([cat, item, q, cost], i) => {
    const r = 3 + i;
    parts.push(row(r, [cat, item, q, cost, `=C${r + 1}*D${r + 1}`]));
  });
  const last = 3 + items.length; // first empty row after the items
  parts.push(row(last + 1, ["", "Total", `=SUM(C4:C${last})`, "", `=SUM(E4:E${last})`], { b: true, bd: { t: "thin #8f86f0" } }));
  parts.push(styleCells([...colRange(3, 3, last), ...colRange(4, 3, last + 1)], MONEY));
  // Summary by category, feeding the chart
  parts.push(row(2, ["", "", "", "", "", "", "Category", "Spend"], null));
  parts.push(styleCells(["2:6", "2:7"], HEAD));
  ["Hardware", "Software", "Fieldwork", "Printing"].forEach((cat, i) => {
    parts.push(row(3 + i, ["", "", "", "", "", "", cat, `=SUMIF(A4:A${last},G${4 + i},E4:E${last})`]));
    parts.push(styleCells([`${3 + i}:7`], MONEY));
  });
  return [sheet("Budget", parts, {
    cols: { 0: { w: 110 }, 1: { w: 220 }, 2: { w: 80 }, 3: { w: 110 }, 4: { w: 120 }, 5: { w: 30 }, 6: { w: 110 }, 7: { w: 120 } },
    freeze: { rows: 3, cols: 0 },
    charts: [{ id: "spend", type: "doughnut", range: "G3:H7", title: "Spend by category", anchor: { r: 9, c: 6, dx: 0, dy: 0 }, w: 420, h: 280, headers: true, seriesIn: "cols", legend: true }],
    rules: [{ id: "big", type: "top", range: `E4:E${last}`, value: 2, style: { bg: "#fff1d6", fc: "#8a5a00" } }],
  })];
}

// ---------- Survey responses ----------
function survey() {
  const answers = ["Strongly agree", "Agree", "Neutral", "Disagree", "Strongly disagree"];
  const people = [
    ["R001", "Level 300", "Computer Science", "Agree", 4],
    ["R002", "Level 400", "Business Administration", "Strongly agree", 5],
    ["R003", "Level 200", "Engineering", "Neutral", 3],
    ["R004", "Level 400", "Computer Science", "Agree", 4],
    ["R005", "Level 300", "Engineering", "Disagree", 2],
    ["R006", "Level 100", "Business Administration", "Agree", 4],
    ["R007", "Level 400", "Engineering", "Strongly agree", 5],
    ["R008", "Level 200", "Computer Science", "Neutral", 3],
  ];
  const parts = [row(0, ["Respondent", "Year", "Major", "“The tool saves me time”", "Rating (1–5)"], HEAD)];
  people.forEach((p, i) => parts.push(row(1 + i, p)));
  const n = people.length + 1;
  const responses = sheet("Responses", parts, {
    cols: { 0: { w: 100 }, 1: { w: 90 }, 2: { w: 190 }, 3: { w: 200 }, 4: { w: 100 } },
    freeze: { rows: 1, cols: 1 },
    validation: [{ id: "likert", range: `D2:D200`, list: answers }],
    rules: [{ id: "rating", type: "bar", range: `E2:E200`, color: "#2a78d6" }],
  });
  const sum = [
    { cells: { "0:0": "Summary" }, styles: { "0:0": TITLE } },
    row(2, ["Answer", "Count", "Share"], HEAD),
  ];
  answers.forEach((a, i) => {
    const r = 3 + i;
    sum.push(row(r, [a, `=COUNTIF(Responses!D2:D${n},A${r + 1})`, `=IFERROR(B${r + 1}/SUM(B$4:B$8),0)`]));
    sum.push(styleCells([`${r}:2`], { nf: "0%" }));
  });
  sum.push(row(9, ["Responses", `=COUNTA(Responses!A2:A200)`], { b: true }));
  sum.push(row(10, ["Average rating", `=IFERROR(AVERAGE(Responses!E2:E200),0)`], { b: true }));
  sum.push(styleCells(["10:1"], { b: true, nf: "0.00" }));
  const summary = sheet("Summary", sum, {
    cols: { 0: { w: 160 }, 1: { w: 90 }, 2: { w: 90 } },
    charts: [{ id: "answers", type: "bar", range: "A3:B8", title: "Answers", anchor: { r: 2, c: 4, dx: 0, dy: 0 }, w: 460, h: 280, headers: true, seriesIn: "cols", legend: false }],
  });
  return [responses, summary];
}

// ---------- Experiment / data log ----------
function dataLog() {
  const runs = [[1, "14/12/2026", 21.4, 22.0], [2, "14/12/2026", 23.1, 22.0], [3, "15/12/2026", 22.6, 22.0], [4, "15/12/2026", 24.9, 22.0], [5, "16/12/2026", 22.2, 22.0], [6, "16/12/2026", 21.7, 22.0]];
  const parts = [row(0, ["Run", "Date", "Measured", "Expected", "Error", "Error %"], HEAD)];
  runs.forEach((r, i) => {
    const n = i + 2;
    parts.push(row(1 + i, [...r, `=C${n}-D${n}`, `=IFERROR(E${n}/D${n},0)`]));
    parts.push(styleCells([`${1 + i}:5`], { nf: "0.0%" }));
    parts.push(styleCells([`${1 + i}:2`, `${1 + i}:3`, `${1 + i}:4`], { nf: "0.00" }));
  });
  const end = runs.length + 1;
  const stats = [["Mean", `=AVERAGE(C2:C${end})`], ["Standard deviation", `=STDEV.S(C2:C${end})`], ["Minimum", `=MIN(C2:C${end})`], ["Maximum", `=MAX(C2:C${end})`], ["Runs", `=COUNT(C2:C${end})`]];
  stats.forEach(([label, f], i) => { parts.push(row(1 + i, ["", "", "", "", "", "", "", label, f])); parts.push(styleCells([`${1 + i}:7`], { b: true }), styleCells([`${1 + i}:8`], { nf: "0.00" })); });
  return [sheet("Data", parts, {
    cols: { 0: { w: 60 }, 1: { w: 110 }, 4: { w: 90 }, 5: { w: 90 }, 6: { w: 30 }, 7: { w: 150 } },
    freeze: { rows: 1, cols: 0 },
    charts: [{ id: "runs", type: "line", range: `A1:A${end},C1:D${end}`, title: "Measured against expected", anchor: { r: 8, c: 7, dx: 0, dy: 0 }, w: 460, h: 260, headers: true, seriesIn: "cols", legend: true }],
    rules: [{ id: "off", type: "formula", range: `F2:F200`, value: "ABS(F2)>0.05", style: { bg: "#fde7e7", fc: "#a52020" } }],
  })];
}

// ---------- Project plan ----------
function plan() {
  const tasks = [
    ["Literature review", "Ama", "05/01/2027", "23/01/2027", "Done"],
    ["Requirements and design", "Kofi", "19/01/2027", "06/02/2027", "Done"],
    ["Prototype", "Esi", "02/02/2027", "06/03/2027", "In progress"],
    ["User testing", "Ama", "02/03/2027", "20/03/2027", "Not started"],
    ["Write-up", "Kofi", "16/03/2027", "17/04/2027", "Not started"],
  ];
  const parts = [row(0, ["Task", "Owner", "Start", "End", "Days", "Status"], HEAD)];
  tasks.forEach((t, i) => {
    const n = i + 2;
    parts.push(row(1 + i, [...t.slice(0, 4), `=D${n}-C${n}`, t[4]]));
  });
  return [sheet("Plan", parts, {
    cols: { 0: { w: 200 }, 1: { w: 90 }, 2: { w: 100 }, 3: { w: 100 }, 4: { w: 60 }, 5: { w: 110 } },
    freeze: { rows: 1, cols: 1 },
    validation: [{ id: "status", range: "F2:F200", list: ["Not started", "In progress", "Blocked", "Done"] }],
    rules: [
      { id: "done", type: "text", range: "F2:F200", value: "Done", style: { bg: "#e3f6e3", fc: "#106b10" } },
      { id: "blocked", type: "text", range: "F2:F200", value: "Blocked", style: { bg: "#fde7e7", fc: "#a52020" } },
      { id: "days", type: "scale", range: "E2:E200", color: "#2a78d6" },
    ],
    charts: [{ id: "days", type: "bar", range: `A1:A${tasks.length + 1},E1:E${tasks.length + 1}`, title: "Days per task", anchor: { r: 8, c: 0, dx: 0, dy: 0 }, w: 480, h: 260, headers: true, seriesIn: "cols", legend: false, horizontal: true }],
  })];
}

export const SHEET_TEMPLATES = {
  "sheet": { name: "Blank spreadsheet", title: "Untitled spreadsheet", sheets: () => [{ name: "Sheet1" }] },
  "sheet-budget": { name: "Project budget", title: "Project budget", sheets: budget },
  "sheet-survey": { name: "Survey results", title: "Survey results", sheets: survey },
  "sheet-data": { name: "Experiment log", title: "Experiment log", sheets: dataLog },
  "sheet-plan": { name: "Project plan", title: "Project plan", sheets: plan },
};
export const isSheet = (template) => template === "sheet" || String(template || "").startsWith("sheet-");
export const templateSheets = (template) => (SHEET_TEMPLATES[template] || SHEET_TEMPLATES.sheet).sheets();
