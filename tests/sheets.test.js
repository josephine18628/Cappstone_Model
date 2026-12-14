import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "../collab/node_modules/yjs/dist/yjs.mjs";
import { colName, colIndex, parseA1, parseRange, formatRange, quoteSheet } from "../lib/sheets/address.js";
import { moveFormula, insertInFormula, deleteInFormula, renameInFormula, refsIn, canonicalSheets } from "../lib/sheets/refs.js";
import { readInput, display, changeDecimals, compareValues, toSerial } from "../lib/sheets/values.js";
import { Calc, evaluateWorkbook, functionNames } from "../lib/sheets/engine.js";
import { openWorkbook, shiftRange, cleanSheetName } from "../lib/sheets/model.js";
import { SHEET_TEMPLATES, templateSheets, isSheet } from "../lib/sheets/templates.js";
import { createD1 } from "./helpers/d1.js";
import { fakeRooms } from "./helpers/fake-room.js";
import { handleMessage, toolList } from "../lib/mcp/server.js";
import { gateFor } from "../lib/features.js";
import { editorPath } from "../lib/documents.js";

// A workbook from { "Sheet name": { A1: "…", B2: "=…" } }, evaluated
function book(spec) {
  const sheets = Object.entries(spec).map(([name, cells], i) => ({
    id: "s" + i, name,
    cells: Object.fromEntries(Object.entries(cells).map(([ref, v]) => { const a = parseA1(ref); return [`${a.r}:${a.c}`, v]; })),
  }));
  const calc = evaluateWorkbook({ sheets });
  const at = (ref, sheet = 0) => { const a = parseA1(ref); return calc.value("s" + sheet, a.r, a.c); };
  return { calc, at, sheets };
}
const shown = (v) => (v && v.error ? v.error : v);

test("addresses: column letters, A1 references and ranges", () => {
  assert.equal(colName(0), "A");
  assert.equal(colName(25), "Z");
  assert.equal(colName(26), "AA");
  assert.equal(colName(701), "ZZ");
  assert.equal(colIndex("AB"), 27);
  assert.deepEqual(parseA1("$C$12"), { r: 11, c: 2 });
  assert.equal(parseA1("12C"), null);
  assert.deepEqual(parseRange("'Q1 Sales'!B2:A1"), { sheet: "Q1 Sales", r1: 0, c1: 0, r2: 1, c2: 1 });
  assert.equal(parseRange("C:C").c1, 2);
  assert.equal(parseRange("2:4").r2, 3);
  assert.equal(formatRange({ sheet: "Q1 Sales", r1: 0, c1: 0, r2: 4, c2: 2 }), "'Q1 Sales'!A1:C5");
  assert.equal(quoteSheet("Budget"), "Budget");
  assert.equal(quoteSheet("Ama's data"), "'Ama''s data'");
});

test("formulas follow when they're filled, and when rows, columns and sheets change", () => {
  assert.equal(moveFormula("SUM(A1:B2)+$C$1+C$1+$D2", 2, 1), "SUM(B3:C4)+$C$1+D$1+$D4");
  assert.equal(moveFormula('IF(A1="B2",LOG10(A1),"")', 1, 0), 'IF(A2="B2",LOG10(A2),"")', "strings and function names are left alone");
  assert.equal(moveFormula("A1", -5, 0), "#REF!", "moving off the sheet");
  const ins = { formulaSheet: "S", targetSheet: "S", axis: "row", at: 2, count: 3 };
  assert.equal(insertInFormula("SUM(A1:A5)+A2+A3", ins), "SUM(A1:A8)+A2+A6");
  assert.equal(insertInFormula("Other!A5+A5", ins), "Other!A5+A8", "only the sheet that changed");
  const del = { formulaSheet: "S", targetSheet: "S", axis: "row", at: 1, count: 2 };
  assert.equal(deleteInFormula("SUM(A1:A5)+A2+A6", del), "SUM(A1:A3)+#REF!+A4");
  assert.equal(deleteInFormula("SUM(B1:D1)", { formulaSheet: "S", targetSheet: "S", axis: "col", at: 2, count: 1 }), "SUM(B1:C1)");
  assert.equal(renameInFormula("Budget!B2*'Budget'!C3", "Budget", "Q1 Budget"), "'Q1 Budget'!B2*'Q1 Budget'!C3");
  assert.equal(renameInFormula("budget!B2", "Budget", "Costs"), "Costs!B2", "sheet names match in any case");
  assert.equal(insertInFormula("budget!A5", { formulaSheet: "Other", targetSheet: "Budget", axis: "row", at: 2, count: 1 }), "budget!A6");
  assert.equal(canonicalSheets("sheet1!b2*'q1 sales'!a1+nope!a1", (n) => ({ sheet1: "Sheet1", "q1 sales": "Q1 Sales" })[n.toLowerCase()] || null), "Sheet1!B2*'Q1 Sales'!A1+nope!a1");
  assert.deepEqual(refsIn("SUM(A1:B2)+Sheet2!C3").map((r) => r.text), ["A1:B2", "Sheet2!C3"]);
});

test("typed entries: numbers, money, percentages, day-first dates, times and text", () => {
  assert.deepEqual(readInput("1,250.5"), { kind: "number", value: 1250.5 });
  assert.deepEqual(readInput("12%"), { kind: "number", value: 0.12, format: "0%" });
  assert.equal(readInput("GH₵1,200").value, 1200);
  assert.equal(readInput("GH₵1,200").format, '"GH₵"#,##0.00');
  assert.equal(readInput("(₦500)").value, -500);
  assert.equal(readInput("05/01/2027").value, toSerial(2027, 1, 5), "day first");
  assert.equal(readInput("31/02/2027").kind, "text", "not a real date");
  assert.equal(readInput("14 Dec 2026").value, toSerial(2026, 12, 14));
  assert.equal(readInput("2:30 PM").value, 14.5 / 24);
  assert.deepEqual(readInput("'0244123456"), { kind: "text", value: "0244123456" });
  assert.equal(readInput("TRUE").value, true);
  assert.equal(readInput("=A1").kind, "formula");
  assert.equal(readInput("hello").kind, "text");
});

test("values are shown with their number formats", () => {
  assert.equal(display(1234.5, '"GH₵"#,##0.00').text, "GH₵1,234.50");
  assert.equal(display(0.125, "0.0%").text, "12.5%");
  assert.equal(display(toSerial(2026, 12, 14), "dd/mm/yyyy").text, "14/12/2026");
  assert.deepEqual(display(-5, "#,##0.00_);[Red](#,##0.00)"), { text: "(5.00)", color: "#d93025" });
  assert.equal(display(1 / 3).text, "0.3333333333");
  assert.equal(display(123456789012).text, "1.23457E+11");
  assert.equal(display({ error: "#DIV/0!" }).text, "#DIV/0!");
  assert.equal(changeDecimals("0.00", 1), "0.000");
  assert.equal(changeDecimals('"GH₵"#,##0.00', -2), '"GH₵"#,##0');
  assert.equal(changeDecimals(null, 1), "0.0");
  assert.equal(changeDecimals("#,##0.00_);[Red](#,##0.00)", 1), "#,##0.000_);[Red](#,##0.000)");
  assert.equal(changeDecimals("0%", 1), "0.0%");
  assert.ok(compareValues(2, "a") < 0 && compareValues("b", "A") > 0 && compareValues(null, 1) > 0, "numbers, then text, empties last");
});

test("the engine computes Excel formulas across sheets, with Excel's errors", () => {
  const { at } = book({
    Budget: {
      A1: "Item", B1: "Cost", A2: "Laptop", B2: "4500", A3: "Data", B3: "350.5", A4: "Printing", B4: "120",
      D1: "=SUM(B2:B4)", D2: "=XLOOKUP(\"Data\",A2:A4,B2:B4)", D3: "='Q1 Sales'!A1+'Q1 Sales'!A2", D4: "=SUMIFS(B2:B4,A2:A4,\"D*\")",
      D5: "=COUNTIFS(B2:B4,\">100\",A2:A4,\"<>Laptop\")", D6: "=1/0", D7: "=NOPE(1)", D8: "=IFERROR(1/0,\"oops\")", D9: "=SUM(",
      D10: "=SUMPRODUCT((A2:A4=\"Data\")*B2:B4)", D11: "=SUM(D6,1)", D12: "=COUNT(D6,B2)", D13: "=INDIRECT(\"B2\")*2", D14: "=SUM(OFFSET(B2,1,0,2,1))",
      D15: "=ROUND(PMT(0.05/12,60,10000),2)", D16: "=TEXTJOIN(\", \",TRUE,A2:A4)", D17: "=AVERAGEIF(B2:B4,\">200\")", D18: "=Missing!A1",
    },
    "Q1 Sales": { A1: "1000", A2: "2500" },
  });
  assert.equal(at("D1"), 4970.5);
  assert.equal(at("D2"), 350.5);
  assert.equal(at("D3"), 3500);
  assert.equal(at("D4"), 350.5, "wildcards");
  assert.equal(at("D5"), 2);
  assert.equal(shown(at("D6")), "#DIV/0!");
  assert.equal(shown(at("D7")), "#NAME?");
  assert.match(at("D7").message, /no function called NOPE/);
  assert.equal(at("D8"), "oops");
  assert.equal(shown(at("D9")), "#ERROR!");
  assert.equal(at("D10"), 350.5, "operators work item by item over ranges");
  assert.equal(shown(at("D11")), "#DIV/0!", "an error in an argument is the result");
  assert.equal(at("D12"), 1, "COUNT skips errors");
  assert.equal(at("D13"), 9000);
  assert.equal(at("D14"), 470.5);
  assert.equal(at("D15"), -188.71);
  assert.equal(at("D16"), "Laptop, Data, Printing");
  assert.equal(at("D17"), 2425.25);
  assert.equal(shown(at("D18")), "#REF!");
  assert.ok(functionNames().length > 400);
  for (const fn of ["XLOOKUP", "FILTER", "SORT", "UNIQUE", "SUMIFS", "STDEV.S", "OFFSET", "INDIRECT", "TEXTJOIN", "SEQUENCE"]) assert.ok(functionNames().includes(fn), fn);
});

test("dynamic arrays spill, block with #SPILL! and free up again", () => {
  const cells = new Map();
  const set = (ref, v) => { const a = parseA1(ref); cells.set(`${a.r}:${a.c}`, v); return a; };
  const calc = new Calc({ sheets: () => [{ id: "a", name: "S" }], input: (id, r, c) => cells.get(`${r}:${c}`), extent: () => ({ rows: 30, cols: 12 }) });
  const v = (ref) => { const a = parseA1(ref); return calc.value("a", a.r, a.c); };
  const change = (ref, value) => { const a = set(ref, value); calc.changed("a", a.r, a.c); calc.recalc(); };
  set("A1", "=SEQUENCE(3,2,10,5)");
  set("D1", "=SUM(A1:B3)");
  assert.deepEqual([v("A1"), v("B1"), v("A3"), v("B3")], [10, 15, 30, 35]);
  assert.equal(v("D1"), 135);
  change("A2", "blocker");
  assert.equal(shown(v("A1")), "#SPILL!");
  assert.equal(v("B1"), null);
  change("A2", "");
  assert.equal(v("A1"), 10);
  assert.equal(v("D1"), 135);
  // FILTER, SORT, UNIQUE
  ["Laptop", "Data", "Printing", "Data"].forEach((x, i) => set(`F${i + 1}`, x));
  ["4500", "350.5", "120", "90"].forEach((x, i) => set(`G${i + 1}`, x));
  set("I1", "=FILTER(F1:F4,G1:G4>200)");
  set("J1", "=SORT(G1:G4,1,-1)");
  set("K1", "=UNIQUE(F1:F4)");
  assert.deepEqual([v("I1"), v("I2"), v("I3")], ["Laptop", "Data", null]);
  assert.deepEqual([v("J1"), v("J2"), v("J4")], [4500, 350.5, 90]);
  assert.deepEqual([v("K1"), v("K2"), v("K3"), v("K4")], ["Laptop", "Data", "Printing", null]);
});

test("recalculation is incremental, and long chains and circles are handled", () => {
  const N = 3000;
  const cells = new Map();
  for (let i = 0; i < N; i++) cells.set(`${i}:0`, i ? `=A${i}+1` : "1");
  const calc = new Calc({ sheets: () => [{ id: "a", name: "S" }], input: (id, r, c) => cells.get(`${r}:${c}`), extent: () => ({ rows: N, cols: 1 }) });
  assert.equal(calc.value("a", N - 1, 0), N, "computed from the bottom without overflowing the stack");
  cells.set("0:0", "10");
  calc.changed("a", 0, 0);
  const redone = calc.recalc();
  assert.equal(calc.value("a", N - 1, 0), N + 9);
  assert.equal(redone.length, N, "only the chain recalculates");
  const { at } = book({ S: { A1: "=B1+1", B1: "=A1*2", C1: "=A1", D1: "=1/0", E1: "=D1" } });
  assert.equal(shown(at("A1")), "#CIRC!");
  assert.equal(shown(at("C1")), "#CIRC!");
  assert.equal(shown(at("E1")), "#DIV/0!", "a bare reference passes an error on");
});

test("a shared workbook: two people editing, structural changes and renames keep formulas right", () => {
  const d1 = new Y.Doc(), d2 = new Y.Doc();
  d1.on("update", (u, o) => { if (o !== "remote") Y.applyUpdate(d2, u, "remote"); });
  d2.on("update", (u, o) => { if (o !== "remote") Y.applyUpdate(d1, u, "remote"); });
  const a = openWorkbook(d1, Y), b = openWorkbook(d2, Y);
  a.initialize([{ name: "Budget", cells: { "0:0": "Item", "1:1": "4500", "2:1": "350", "3:1": "=SUM(B2:B3)" } }, { name: "Summary", cells: { "0:0": "=Budget!B4*2" } }]);
  const [bud, sum] = b.sheets();
  assert.equal(b.input(bud.id, 3, 1), "=SUM(B2:B3)");
  b.insert(bud.id, "row", 1, 2);
  assert.equal(a.input(bud.id, 5, 1), "=SUM(B4:B5)");
  assert.equal(a.input(sum.id, 0, 0), "=Budget!B6*2", "other sheets' formulas follow");
  a.remove(bud.id, "row", 3, 1);
  assert.equal(b.input(bud.id, 4, 1), "=SUM(B4:B4)");
  a.renameSheet(bud.id, "Q1 Budget");
  assert.equal(b.input(sum.id, 0, 0), "='Q1 Budget'!B5*2");
  assert.throws(() => a.renameSheet(sum.id, "q1 budget"), /already a sheet/);
  // Typing and formatting the same cell at once both survive
  a.setCells(bud.id, [{ r: 0, c: 2, input: "Notes" }]);
  b.setCells(bud.id, [{ r: 0, c: 2, style: { b: true } }]);
  assert.equal(b.input(bud.id, 0, 2), "Notes");
  assert.deepEqual(a.style(bud.id, 0, 2), { b: true });
  // Merges move with inserted columns; charts and rules follow rows
  a.merge(bud.id, { r1: 0, c1: 0, r2: 0, c2: 1 });
  b.insert(bud.id, "col", 0, 1);
  assert.deepEqual(a.merges(bud.id), [{ r1: 0, c1: 1, r2: 0, c2: 2 }]);
  const chart = a.putItem(sum.id, "charts", { type: "bar", range: "'Q1 Budget'!B1:C9", anchor: { r: 0, c: 3 } });
  b.insert(bud.id, "row", 0, 1);
  assert.equal(a.items(sum.id, "charts").find((c) => c.id === chart).range, "'Q1 Budget'!B2:C10");
  a.deleteSheet(bud.id);
  assert.equal(b.input(sum.id, 0, 0), "=#REF!*2");
  assert.throws(() => a.deleteSheet(sum.id), /at least one sheet/);
  assert.equal(shiftRange({ r1: 2, c1: 0, r2: 6, c2: 0 }, true, 3, -2).r2, 4);
  assert.equal(shiftRange({ r1: 3, c1: 0, r2: 4, c2: 0 }, true, 3, -2), null);
  assert.equal(cleanSheetName("a/b:c*?"), "a b c");
});

test("every template opens without formula errors", () => {
  for (const id of Object.keys(SHEET_TEMPLATES)) {
    assert.ok(isSheet(id));
    const sheets = templateSheets(id).map((s, i) => ({ id: "s" + i, ...s }));
    const calc = evaluateWorkbook({ sheets });
    for (const s of sheets) for (const [k, v] of Object.entries(s.cells || {})) {
      if (v[0] !== "=") continue;
      const [r, c] = k.split(":").map(Number);
      const val = calc.value(s.id, r, c);
      assert.ok(!(val && val.error), `${id} ${s.name}!${k} ${v} → ${JSON.stringify(val)}`);
    }
  }
  assert.ok(!isSheet("blank") && !isSheet("latex-ieee"));
  assert.equal(editorPath("sheet-budget"), "/sheet");
  assert.equal(editorPath("latex-ieee"), "/tex");
  assert.equal(gateFor("/sheet"), "sheets");
});

// ---------- agents ----------
const user = { id: "u1", name: "Ama Mensah", email: "ama@example.com" };
function setup() {
  const DB = createD1();
  DB.raw.prepare("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', ?)").run(user.id, user.name, user.email, Date.now());
  const rooms = fakeRooms();
  const ctx = { env: { DB, DOCS: rooms.DOCS }, user, token: { id: "t1" }, agentName: "Claude" };
  let n = 0;
  const call = async (name, args) => {
    const res = await handleMessage(ctx, { jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } });
    return res.result;
  };
  return { call, rooms, DB };
}
const ok = (r) => { assert.equal(r.isError, undefined, r.content && r.content[0].text); return r.structuredContent; };

test("an agent builds a spreadsheet: data, formulas, structure, formatting and a chart, all live", async () => {
  const { call, rooms } = setup();
  for (const n of ["read_spreadsheet", "create_spreadsheet", "write_cells", "change_sheet", "add_chart"]) assert.ok(toolList().some((t) => t.name === n), n);
  const made = ok(await call("create_spreadsheet", { title: "Fieldwork costs", sheets: [{ name: "Costs", rows: [["Item", "Amount"], ["Transport", "GH₵480"], ["Snacks", 120]] }] }));
  assert.match(made.url, /\/sheet\?id=/);
  assert.deepEqual(made.sheets, ["Costs"]);

  const wrote = ok(await call("write_cells", { document_id: made.id, sheet: "Costs", cells: [{ ref: "A4", value: "Total" }, { ref: "B4", value: "=SUM(B2:B3)" }, { ref: "B5", value: "=B4/0" }] }));
  assert.deepEqual(wrote.written.find((w) => w.ref === "B4"), { ref: "B4", formula: "=SUM(B2:B3)", value: 600 });
  assert.deepEqual(wrote.errors, ["B5 =B4/0 → #DIV/0!"]);

  ok(await call("change_sheet", { document_id: made.id, action: "insert_rows", at: "3", count: 1 }));
  ok(await call("write_cells", { document_id: made.id, start: "A3", values: [["Printing", 75]] }));
  ok(await call("change_sheet", { document_id: made.id, action: "format", range: "B2:B5", format: { number_format: '"GH₵"#,##0.00', bold: true } }));
  ok(await call("change_sheet", { document_id: made.id, action: "add_sheet", name: "Notes" }));
  const chart = ok(await call("add_chart", { document_id: made.id, sheet: "Costs", type: "bar", range: "A1:B4", title: "Costs", at: "D2" }));
  assert.ok(chart.chart);

  const read = ok(await call("read_spreadsheet", { document_id: made.id, sheet: "Costs", formulas: true }));
  const costs = read.sheets[0];
  assert.deepEqual(read.sheetNames, ["Costs", "Notes"]);
  assert.deepEqual(costs.rows[4], ["Total", "GH₵675.00"], "the total took in the inserted row and shows as cedis");
  assert.deepEqual(costs.formulas[0], { ref: "B5", formula: "=SUM(B2:B4)" });
  assert.deepEqual(costs.charts, [{ id: chart.chart, type: "bar", title: "Costs", range: "A1:B4" }]);
  const part = ok(await call("read_spreadsheet", { document_id: made.id, range: "A2:B3" }));
  assert.deepEqual(part.sheets[0].rows, [["Transport", "GH₵480.00"], ["Printing", "GH₵75.00"]]);

  // Wrong tools for the kind of document, and bad input, explain themselves
  const wrong = await call("read_document", { document_id: made.id });
  assert.equal(wrong.isError, true);
  assert.match(wrong.content[0].text, /read_spreadsheet/);
  const badSheet = await call("write_cells", { document_id: made.id, sheet: "Nope", cells: [{ ref: "A1", value: 1 }] });
  assert.match(badSheet.content[0].text, /no sheet called “Nope”.*Costs, Notes/);
  // Everything went through the live room, as the person via the agent
  assert.ok(rooms.edits.every((e) => e.user.name === "Ama Mensah (via Claude)"));
});

test("a spreadsheet from a template is filled in once, and reads back computed", async () => {
  const { call } = setup();
  const made = ok(await call("create_spreadsheet", { title: "Survey", template: "sheet-survey" }));
  assert.deepEqual(made.sheets, ["Responses", "Summary"]);
  const read = ok(await call("read_spreadsheet", { document_id: made.id, sheet: "Summary" }));
  const rows = read.sheets[0].rows;
  assert.deepEqual(rows[3].slice(0, 2), ["Strongly agree", 2]);
  assert.equal(rows[9][1], 8, "responses counted from the other sheet");
  // Created through create_document too
  const viaDoc = ok(await call("create_document", { title: "Budget", template: "sheet-budget" }));
  assert.match(viaDoc.url, /\/sheet\?id=/);
  assert.deepEqual(viaDoc.sheets, ["Budget"]);
});

// ---------- editor logic that doesn't need a browser ----------
import { continueSeries } from "../lib/sheets/fill.js";
import { prepareRules, ruleStyle } from "../lib/sheets/rules.js";
import { toTSV, parseDelimited, toHTML, payloadFrom } from "../lib/sheets/clipboard.js";
import { activeCall, typingName, FUNCTION_HELP } from "../lib/sheets/functions-help.js";
import { chartData } from "../editor/sheet-charts.js";
import { excelFormula } from "../editor/sheet-io.js";

test("the fill handle continues series the way Excel does", () => {
  assert.deepEqual(continueSeries(["1", "2"], 3), ["3", "4", "5"]);
  assert.deepEqual(continueSeries(["5"], 2), ["5", "5"], "one number is copied");
  assert.deepEqual(continueSeries(["Mon"], 3), ["Tue", "Wed", "Thu"]);
  assert.deepEqual(continueSeries(["January", "March"], 2), ["May", "July"]);
  assert.deepEqual(continueSeries(["Q4"], 2), ["Q1", "Q2"]);
  assert.deepEqual(continueSeries(["Item 1"], 2), ["Item 2", "Item 3"]);
  assert.deepEqual(continueSeries(["05/01/2027"], 2), ["06/01/2027", "07/01/2027"]);
  assert.deepEqual(continueSeries(["Jan 2027"], 2), ["Feb 2027", "Mar 2027"]);
  assert.deepEqual(continueSeries(["3", "4"], 2, { back: true }), ["2", "1"], "filling upwards runs the other way");
  assert.deepEqual(continueSeries(["=A1*2"], 2, { offset: (k) => [k, 0] }), ["=A2*2", "=A3*2"]);
  assert.deepEqual(continueSeries(["a", "b"], 3), ["a", "b", "a"]);
});

test("conditional formatting picks the cells each rule describes", () => {
  const vals = { "0:0": 5, "1:0": 50, "2:0": 500, "3:0": "x", "4:0": 5 };
  const at = (r) => vals[`${r}:0`] ?? null;
  const prep = prepareRules([
    { type: "top", range: "A1:A5", value: 1, style: { bg: "#ff0" } },
    { type: "duplicate", range: "A1:A5", style: { fc: "#f00" } },
    { type: "between", range: "A1:A5", value: 10, value2: 100, style: { b: true } },
    { type: "bar", range: "A1:A5", color: "#2a78d6" },
  ], (r) => at(r), { rows: 5, cols: 1 });
  assert.deepEqual(ruleStyle(prep, 2, 0, 500), { bg: "#ff0", bar: { pct: 1, color: "#2a78d6" } });
  assert.equal(ruleStyle(prep, 0, 0, 5).fc, "#f00");
  assert.equal(ruleStyle(prep, 1, 0, 50).b, true);
  assert.equal(ruleStyle(prep, 3, 0, "x"), null);
  assert.equal(ruleStyle(prep, 9, 0, 500), null, "outside the range");
});

test("clipboard: tab-separated text and Kowari's own cells survive a round trip", () => {
  const rows = [["a", "b\tc"], ["1", 'say "hi"\nok']];
  assert.deepEqual(parseDelimited(toTSV(rows)), rows);
  assert.deepEqual(parseDelimited('name,amount\n"Ama, K",5'), [["name", "amount"], ["Ama, K", "5"]]);
  const html = toHTML([[{ text: "<b>", style: { b: true } }]], { cells: [[{ input: "=A1&\"<\"" }]] });
  assert.match(html, /&lt;b&gt;/);
  assert.deepEqual(payloadFrom(html), { cells: [[{ input: '=A1&"<"' }]] });
  assert.equal(payloadFrom("<table><tr><td>x</td></tr></table>"), null);
});

test("formula help knows which argument is being typed", () => {
  assert.deepEqual(activeCall('SUM(A1, IF(B2>3, "a,b", '), { name: "IF", index: 2 });
  assert.equal(activeCall("SUM(A1)+1"), null);
  assert.equal(typingName("=SUM(A1)+AVER"), "AVER");
  assert.equal(typingName('="AVER'), null, "not inside text");
  for (const name of Object.keys(FUNCTION_HELP)) assert.ok(functionNames().includes(name), `${name} has help but isn't supported`);
});

test("charts read their ranges: labels, series, joined areas and blank rows", () => {
  const cells = { A1: "Item", B1: "Cost", C1: "Budget", A2: "Laptop", B2: 4500, C2: 5000, A3: null, B3: null, C3: null, A4: "Data", B4: 350.5, C4: 300 };
  const valueAt = (sheet, r, c) => { const k = String.fromCharCode(65 + c) + (r + 1); return cells[k] ?? null; };
  const d = chartData({ range: "A1:C4", headers: true }, valueAt, "S");
  assert.deepEqual(d.labels, ["Laptop", "Data"]);
  assert.deepEqual(d.series.map((s) => [s.name, s.values]), [["Cost", [4500, 350.5]], ["Budget", [5000, 300]]]);
  const joined = chartData({ range: "A1:A4,C1:C4", headers: true }, valueAt, "S");
  assert.deepEqual(joined.series.map((s) => s.name), ["Budget"]);
  const rows = chartData({ range: "A1:C4", headers: true, seriesIn: "rows" }, valueAt, "S");
  assert.deepEqual(rows.labels, ["Cost", "Budget"]);
  assert.deepEqual(rows.series.map((s) => [s.name, s.values]), [["Laptop", [4500, 5000]], ["Data", [350.5, 300]]], "the blank column isn't a series");
  assert.equal(chartData({ range: "nonsense" }, valueAt, "S"), null);
});

test("newer Excel functions get the prefixes .xlsx files need", () => {
  assert.equal(excelFormula('IFERROR(XLOOKUP("SORT(",A1:A3,B1:B3),SORT(B1:B3))+STDEV.S(B1:B3)+SUM(1)'), 'IFERROR(_xlfn.XLOOKUP("SORT(",A1:A3,B1:B3),_xlfn._xlws.SORT(B1:B3))+_xlfn.STDEV.S(B1:B3)+SUM(1)');
  assert.equal(excelFormula("FILTER(A:A,B:B>1)"), "_xlfn._xlws.FILTER(A:A,B:B>1)");
});

test("the server's bundled engine (lib/sheets/server.js) is up to date with the engine", async () => {
  const server = await import("../lib/sheets/server.js");
  for (const id of Object.keys(SHEET_TEMPLATES)) {
    const sheets = templateSheets(id).map((s, i) => ({ id: "s" + i, ...s }));
    const a = evaluateWorkbook({ sheets }), b = server.evaluateWorkbook({ sheets });
    for (const s of sheets) for (const k of Object.keys(s.cells || {})) {
      const [r, c] = k.split(":").map(Number);
      assert.deepEqual(b.value(s.id, r, c), a.value(s.id, r, c), `${id} ${k}: run npm run build:sheets`);
    }
  }
  const { at } = book({ S: { A1: "apple", A2: "Banana", B1: '=XMATCH("banana",A1:A2)', B2: "=D1", D1: "=1/0" } });
  const b = server.evaluateWorkbook({ sheets: [{ id: "s0", name: "S", cells: { "0:0": "apple", "1:0": "Banana", "0:1": '=XMATCH("banana",A1:A2)', "1:1": "=D1", "0:3": "=1/0" } }] });
  assert.deepEqual([b.value("s0", 0, 1), b.value("s0", 1, 1)], [at("B1"), at("B2")]);
});

test("dataset files that open in the spreadsheet editor: CSV, .xlsx and .xls files the dataset lists, nothing else", async () => {
  const { sheetFiles } = await import("../functions/api/datasets/file.js");
  const files = sheetFiles({
    title: "Revenue",
    files: [
      { name: "Revenue 2014 (CSV)", url: "https://data.gov.gh/files/revenue.csv" },
      { name: "Yields (EXCEL)", url: "https://data.gov.gh/files/yields.xlsx" },
      { name: "Old workbook (EXCEL)", url: "https://data.gov.gh/files/old.xls" },
      { name: "Report (PDF)", url: "https://data.gov.gh/files/report.pdf" },
      { name: "data.csv", url: "javascript:alert(1)" },
    ],
    links: { csv: "https://api.worldbank.org/x.csv", excel: "" },
  });
  assert.deepEqual(files.map((f) => f.url), ["https://data.gov.gh/files/revenue.csv", "https://data.gov.gh/files/yields.xlsx", "https://data.gov.gh/files/old.xls", "https://api.worldbank.org/x.csv"]);
});

test("charts are written into .xlsx downloads, linked to the sheet's cells", async () => {
  const { chartRefs, chartXml, addCharts } = await import("../editor/sheet-xlsx-charts.js");
  const { zipSync, unzipSync, strToU8, strFromU8 } = await import("../editor/node_modules/fflate/esm/index.mjs");
  const cells = { "0:0": "Item", "0:1": "Cost", "1:0": "Laptop", "1:1": 4500, "2:0": "Data", "2:1": 350.5 };
  const value = (sheet, r, c) => cells[`${r}:${c}`] ?? null;
  const refs = chartRefs({ range: "A1:B3", headers: true }, "Q1 Budget", value);
  assert.deepEqual(refs.cat, { ref: "'Q1 Budget'!$A$2:$A$3", values: ["Laptop", "Data"] });
  assert.equal(refs.series[0].ref, "'Q1 Budget'!$B$2:$B$3");
  assert.equal(refs.series[0].name.ref, "'Q1 Budget'!$B$1");
  const xml = chartXml({ type: "bar", horizontal: true, title: "Costs & fees", range: "A1:B3" }, refs);
  assert.match(xml, /<c:barDir val="bar"\/>/);
  assert.match(xml, /Costs &amp; fees/);
  assert.match(xml, /<c:pt idx="0"><c:v>4500<\/c:v><\/c:pt>/);
  // A minimal workbook, as ExcelJS writes it
  const xlsx = zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'),
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Q1 Budget" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet xmlns="main" xmlns:r="rel"><sheetData/><pageMargins/><legacyDrawing r:id="rId9"/></worksheet>'),
  });
  const out = unzipSync(addCharts(xlsx, [{ name: "Q1 Budget", charts: [{ type: "pie", range: "A1:B3", refs, anchor: { r: 1, c: 3 }, w: 400, h: 300 }] }]));
  const ws = strFromU8(out["xl/worksheets/sheet1.xml"]);
  assert.ok(ws.indexOf('<drawing r:id="rIdKowariCharts"/>') < ws.indexOf("<legacyDrawing"), "drawing goes before legacyDrawing, as the schema requires");
  assert.match(strFromU8(out["xl/worksheets/_rels/sheet1.xml.rels"]), /Target="\.\.\/drawings\/drawing1\.xml"/);
  assert.match(strFromU8(out["xl/drawings/drawing1.xml"]), /<xdr:col>3<\/xdr:col>.*cx="3810000"/s);
  assert.match(strFromU8(out["xl/charts/chart1.xml"]), /<c:pieChart>/);
  assert.match(strFromU8(out["[Content_Types].xml"]), /chart1\.xml.*drawing1\.xml/s);
  assert.equal(addCharts(xlsx, [{ name: "Q1 Budget", charts: [] }]), xlsx, "no charts, no change");
  // …and read back on import, as the same Kowari chart
  const { readCharts } = await import("../editor/sheet-xlsx-charts.js");
  const written = addCharts(xlsx, [{ name: "Q1 Budget", charts: [{ type: "bar", horizontal: true, stacked: true, title: "Costs", range: "A1:B3", refs, anchor: { r: 1, c: 3, dx: 4, dy: 0 }, w: 400, h: 300 }] }]);
  const back = readCharts(written);
  assert.deepEqual(back.charts["Q1 Budget"], [{ type: "bar", horizontal: true, stacked: true, title: "Costs", range: "A1:B3", headers: true, seriesIn: "cols", legend: false, anchor: { r: 1, c: 3, dx: 4, dy: 0 }, w: 400, h: 300 }]);
  assert.equal(back.skipped, 0);
});
