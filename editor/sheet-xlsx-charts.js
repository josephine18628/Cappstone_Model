// Charts in .xlsx downloads. ExcelJS writes the workbook but can't create charts, so they're added afterwards:
// the file is unzipped, each sheet with charts gets a drawing (where the chart sits) and one chart part per
// chart (standard DrawingML), linked to the same cell ranges as in Kowari, and the file is zipped again.
// Excel, LibreOffice and Google Sheets draw them and keep them up to date with the cells.
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { parseRange, colName, quoteSheet } from "../lib/sheets/address.js";

const EMU = 9525; // per pixel
const COLORS = ["2A78D6", "EB6834", "1BAF7A", "EDA100", "E87BA4", "008300", "6250D6", "E34948"];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = (sheet, r1, c1, r2, c2) => `${quoteSheet(sheet)}!$${colName(c1)}$${r1 + 1}${r2 === r1 && c2 === c1 ? "" : `:$${colName(c2)}$${r2 + 1}`}`;

// The cells a chart plots, as Excel references: categories and each series (name and values), mirroring how
// Kowari reads the range (sheet-charts.js chartData). value(sheet, r, c) gives a cell's computed value.
export function chartRefs(ch, ownSheet, value) {
  const areas = String(ch.range || "").split(",").map((p) => parseRange(p.trim())).filter(Boolean);
  if (!areas.length) return null;
  const byRows = ch.seriesIn === "rows";
  // Lines of cells: columns (series in columns) or rows (series in rows), across all the areas
  const lines = [];
  for (const rg of areas) {
    const sheet = rg.sheet || ownSheet;
    if (byRows) for (let r = rg.r1; r <= rg.r2; r++) lines.push({ sheet, cells: Array.from({ length: rg.c2 - rg.c1 + 1 }, (_, i) => [r, rg.c1 + i]) });
    else for (let c = rg.c1; c <= rg.c2; c++) lines.push({ sheet, cells: Array.from({ length: rg.r2 - rg.r1 + 1 }, (_, i) => [rg.r1 + i, c]) });
  }
  const headers = ch.headers !== false;
  const at = (line, i) => value(line.sheet, ...line.cells[i]);
  const first = headers ? 1 : 0;
  const ref = (line, from) => { const a = line.cells[from], b = line.cells[line.cells.length - 1]; return abs(line.sheet, a[0], a[1], b[0], b[1]); };
  const values = (line, from) => line.cells.slice(from).map((_, i) => at(line, from + i));
  const hasText = lines[0] && values(lines[0], first).some((v) => typeof v === "string");
  const labelLine = lines.length > 1 && (ch.type === "scatter" || hasText || headers) ? lines[0] : null;
  const series = (labelLine ? lines.slice(1) : lines).map((line, i) => ({
    name: headers ? { ref: ref({ ...line, cells: [line.cells[0]] }, 0), text: String(at(line, 0) ?? `Series ${i + 1}`) } : { text: `Series ${i + 1}` },
    ref: ref(line, first), values: values(line, first),
  })).filter((s) => s.values.some((v) => typeof v === "number") || (headers && s.name.text));
  if (!series.length) return null;
  const cat = labelLine ? { ref: ref(labelLine, first), values: values(labelLine, first) } : null;
  return { cat, series };
}

const strCache = (vals) => `<c:strCache><c:ptCount val="${vals.length}"/>${vals.map((v, i) => (v === null || v === undefined || v === "" ? "" : `<c:pt idx="${i}"><c:v>${esc(typeof v === "object" ? v.error ?? "" : v)}</c:v></c:pt>`)).join("")}</c:strCache>`;
const numCache = (vals) => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${vals.length}"/>${vals.map((v, i) => (typeof v === "number" ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : "")).join("")}</c:numCache>`;
const fill = (hex) => `<c:spPr><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>`;
const line = (hex) => `<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill><a:round/></a:ln></c:spPr>`;

// One chart part (xl/charts/chartN.xml)
export function chartXml(ch, refs) {
  const kind = ch.type === "bar" ? (ch.horizontal ? "bar" : "column") : ch.type || "column";
  const round = kind === "pie" || kind === "doughnut";
  const stacked = Boolean(ch.stacked) && !round && kind !== "scatter";
  const tx = (s) => (s.name.ref ? `<c:tx><c:strRef><c:f>${esc(s.name.ref)}</c:f>${strCache([s.name.text])}</c:strRef></c:tx>` : `<c:tx><c:v>${esc(s.name.text)}</c:v></c:tx>`);
  const cat = refs.cat
    ? refs.cat.values.every((v) => typeof v === "number")
      ? `<c:cat><c:numRef><c:f>${esc(refs.cat.ref)}</c:f>${numCache(refs.cat.values)}</c:numRef></c:cat>`
      : `<c:cat><c:strRef><c:f>${esc(refs.cat.ref)}</c:f>${strCache(refs.cat.values.map((v) => (typeof v === "number" ? String(v) : v)))}</c:strRef></c:cat>`
    : "";
  const val = (s, tag = "c:val") => `<${tag}><c:numRef><c:f>${esc(s.ref)}</c:f>${numCache(s.values)}</c:numRef></${tag}>`;
  const series = (round ? refs.series.slice(0, 1) : refs.series.slice(0, 8)).map((s, i) => {
    const color = COLORS[i % COLORS.length];
    if (round) {
      const points = s.values.map((_, j) => `<c:dPt><c:idx val="${j}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${COLORS[j % COLORS.length]}"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join("");
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}${points}${cat}${val(s)}</c:ser>`;
    }
    if (kind === "scatter") {
      const x = refs.cat ? `<c:xVal><c:numRef><c:f>${esc(refs.cat.ref)}</c:f>${numCache(refs.cat.values)}</c:numRef></c:xVal>` : "";
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr></c:marker>${x}${val(s, "c:yVal")}<c:smooth val="0"/></c:ser>`;
    }
    if (kind === "line") return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}${line(color)}<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr></c:marker>${cat}${val(s)}<c:smooth val="0"/></c:ser>`;
    if (kind === "area") return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}<c:spPr><a:solidFill><a:srgbClr val="${color}"><a:alpha val="45000"/></a:srgbClr></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:ln></c:spPr>${cat}${val(s)}</c:ser>`;
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s)}${fill(color)}<c:invertIfNegative val="0"/>${cat}${val(s)}</c:ser>`;
  }).join("");
  const axes = '<c:axId val="500000001"/><c:axId val="500000002"/>';
  const grouping = stacked ? "stacked" : "standard";
  let plot;
  if (kind === "column" || kind === "bar") plot = `<c:barChart><c:barDir val="${kind === "bar" ? "bar" : "col"}"/><c:grouping val="${stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${series}<c:gapWidth val="80"/>${stacked ? '<c:overlap val="100"/>' : ""}${axes}</c:barChart>`;
  else if (kind === "line") plot = `<c:lineChart><c:grouping val="${grouping}"/><c:varyColors val="0"/>${series}<c:marker val="1"/>${axes}</c:lineChart>`;
  else if (kind === "area") plot = `<c:areaChart><c:grouping val="${grouping}"/><c:varyColors val="0"/>${series}${axes}</c:areaChart>`;
  else if (kind === "scatter") plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${series}${axes}</c:scatterChart>`;
  else if (kind === "pie") plot = `<c:pieChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/></c:pieChart>`;
  else plot = `<c:doughnutChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/><c:holeSize val="55"/></c:doughnutChart>`;
  const gridLines = '<c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="E6E6E6"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>';
  const axisText = '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="595959"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>';
  const noLine = '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>';
  const horizontal = kind === "bar";
  const catPos = horizontal ? "l" : "b", valPos = horizontal ? "b" : "l";
  const axisXml = round ? "" : kind === "scatter"
    ? `<c:valAx><c:axId val="500000001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${axisText}<c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
      + `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>${gridLines}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${axisText}<c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
    : `<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${catPos}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${axisText}<c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
      + `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${valPos}"/>${gridLines}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${axisText}<c:crossAx val="500000001"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;
  const title = ch.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1300" b="1"/><a:t>${esc(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    : '<c:autoTitleDeleted val="1"/>';
  const legend = ch.legend !== false && (round || refs.series.length > 1) ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${title}<c:plotArea><c:layout/>${plot}${axisXml}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>`;
}

// Where a chart sits: from its anchor cell (plus offset), with its size, in a sheet's drawing part
function anchorXml(ch, rid, n) {
  const a = ch.anchor || { r: 0, c: 0, dx: 0, dy: 0 };
  return `<xdr:oneCellAnchor><xdr:from><xdr:col>${a.c}</xdr:col><xdr:colOff>${Math.round((a.dx || 0) * EMU)}</xdr:colOff><xdr:row>${a.r}</xdr:row><xdr:rowOff>${Math.round((a.dy || 0) * EMU)}</xdr:rowOff></xdr:from>`
    + `<xdr:ext cx="${Math.round((ch.w || 480) * EMU)}" cy="${Math.round((ch.h || 300) * EMU)}"/>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${n + 1}" name="${esc(ch.title || `Chart ${n}`)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
}

const REL_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
const REL_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
// Where <drawing> may go in a worksheet: before these, in this order (the schema's element order)
const AFTER_DRAWING = ["<legacyDrawing", "<legacyDrawingHF", "<drawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>"];

// bytes: an .xlsx from ExcelJS. sheets: [{ name, charts: [{ ...chart, refs }] }]. Returns the new bytes.
export function addCharts(bytes, sheets) {
  const withCharts = sheets.filter((s) => s.charts.some((c) => c.refs));
  if (!withCharts.length) return bytes;
  const files = unzipSync(bytes);
  const text = (p) => strFromU8(files[p]);
  const put = (p, s) => { files[p] = strToU8(s); };
  // Sheet name → worksheet file, through the workbook and its relationships
  const workbook = text("xl/workbook.xml");
  const wbRels = text("xl/_rels/workbook.xml.rels");
  const targets = {};
  for (const m of wbRels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0]), target = /Target="([^"]+)"/.exec(m[0]);
    if (id && target) targets[id[1]] = target[1].replace(/^\/?(xl\/)?/, "xl/");
  }
  const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const sheetFile = {};
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(m[0]), rid = /r:id="([^"]+)"/.exec(m[0]);
    if (name && rid) sheetFile[unxml(name[1])] = targets[rid[1]];
  }
  let types = text("[Content_Types].xml");
  let chartNo = 0, drawingNo = 0;
  while (files[`xl/charts/chart${chartNo + 1}.xml`]) chartNo++;
  while (files[`xl/drawings/drawing${drawingNo + 1}.xml`]) drawingNo++;
  for (const s of withCharts) {
    const path = sheetFile[s.name];
    if (!path || !files[path]) continue;
    drawingNo++;
    const drawingPath = `xl/drawings/drawing${drawingNo}.xml`;
    const anchors = [];
    const drawingRels = [];
    s.charts.filter((c) => c.refs).forEach((ch, i) => {
      chartNo++;
      put(`xl/charts/chart${chartNo}.xml`, chartXml(ch, ch.refs));
      types = types.replace("</Types>", `<Override PartName="/xl/charts/chart${chartNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
      drawingRels.push(`<Relationship Id="rId${i + 1}" Type="${REL_CHART}" Target="../charts/chart${chartNo}.xml"/>`);
      anchors.push(anchorXml(ch, `rId${i + 1}`, i + 1));
    });
    put(drawingPath, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.join("")}</xdr:wsDr>`);
    put(`xl/drawings/_rels/drawing${drawingNo}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawingRels.join("")}</Relationships>`);
    types = types.replace("</Types>", `<Override PartName="/${drawingPath}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    // The worksheet points at its drawing
    const relsPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
    let rels = files[relsPath] ? text(relsPath) : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    const rid = "rIdKowariCharts";
    rels = rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="${REL_DRAWING}" Target="../drawings/drawing${drawingNo}.xml"/></Relationships>`);
    put(relsPath, rels);
    let ws = text(path);
    if (!/xmlns:r=/.test(ws.slice(0, ws.indexOf(">", ws.indexOf("<worksheet"))))) ws = ws.replace("<worksheet", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
    const at = Math.min(...AFTER_DRAWING.map((t) => ws.indexOf(t)).filter((i) => i > -1));
    ws = ws.slice(0, at) + `<drawing r:id="${rid}"/>` + ws.slice(at);
    put(path, ws);
  }
  put("[Content_Types].xml", types);
  return zipSync(files, { level: 6 });
}

// ---------- reading charts from .xlsx files (import) ----------
const KINDS = { barChart: "bar", bar3DChart: "bar", lineChart: "line", line3DChart: "line", areaChart: "area", area3DChart: "area", pieChart: "pie", pie3DChart: "pie", doughnutChart: "doughnut", scatterChart: "scatter" };

// The charts on each sheet of an .xlsx file, as Kowari charts: { "Sheet name": [chart, …] }. Charts whose
// series can't be expressed as Kowari ranges (say, values typed into the chart itself) are counted in `skipped`.
export function readCharts(bytes) {
  let files;
  try { files = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|_rels\/|worksheets\/(_rels\/)?sheet|drawings\/(_rels\/)?drawing|charts\/chart\d+\.xml)/.test(f.name) }); } catch { return { charts: {}, skipped: 0 }; }
  const text = (p) => (files[p] ? strFromU8(files[p]) : "");
  const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const rels = (path) => {
    const relsPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
    const out = {};
    for (const m of text(relsPath).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /Id="([^"]+)"/.exec(m[0]), target = /Target="([^"]+)"/.exec(m[0]);
      if (!id || !target) continue;
      // Resolve "../drawings/drawing1.xml" against the part's folder
      const parts = path.split("/").slice(0, -1);
      for (const seg of target[1].replace(/^\//, "").split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
      out[id[1]] = target[1].startsWith("/") ? target[1].slice(1) : parts.join("/");
    }
    return out;
  };
  const wbRels = rels("xl/workbook.xml");
  const result = {};
  let skipped = 0;
  for (const m of text("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(m[0]), rid = /r:id="([^"]+)"/.exec(m[0]);
    if (!name || !rid || !wbRels[rid[1]]) continue;
    const sheetPath = wbRels[rid[1]];
    const drawingRid = /<drawing\b[^>]*r:id="([^"]+)"/.exec(text(sheetPath));
    if (!drawingRid) continue;
    const drawingPath = rels(sheetPath)[drawingRid[1]];
    const drawing = text(drawingPath);
    const chartRels = rels(drawingPath);
    const charts = [];
    for (const a of drawing.matchAll(/<xdr:(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/xdr:\1>/g)) {
      const cid = /<c:chart\b[^>]*r:id="([^"]+)"/.exec(a[0]);
      if (!cid || !chartRels[cid[1]]) continue;
      const num = (tag, inside) => { const x = new RegExp(`<xdr:${tag}>(-?\\d+)</xdr:${tag}>`).exec(inside); return x ? Number(x[1]) : 0; };
      const from = /<xdr:from>([\s\S]*?)<\/xdr:from>/.exec(a[0]);
      const to = /<xdr:to>([\s\S]*?)<\/xdr:to>/.exec(a[0]);
      const ext = /<xdr:ext\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(a[0]);
      const anchor = from ? { r: num("row", from[1]), c: num("col", from[1]), dx: Math.round(num("colOff", from[1]) / EMU), dy: Math.round(num("rowOff", from[1]) / EMU) } : { r: 0, c: 0, dx: 0, dy: 0 };
      // Size: from its extent, or roughly from the cells it spans (default sizes, 64 × 20 px)
      let w = 480, h = 300;
      if (ext) { w = Math.round(Number(ext[1]) / EMU); h = Math.round(Number(ext[2]) / EMU); }
      else if (to) { w = Math.max(200, (num("col", to[1]) - anchor.c) * 64 + Math.round((num("colOff", to[1]) - num("colOff", from[1])) / EMU)); h = Math.max(150, (num("row", to[1]) - anchor.r) * 20 + Math.round((num("rowOff", to[1]) - num("rowOff", from[1])) / EMU)); }
      const chart = chartFromXml(text(chartRels[cid[1]]), unxml(name[1]), unxml);
      if (!chart) { skipped++; continue; }
      // A chart placed between two cells keeps that corner, so the importer can size it from the real cells
      const end = to ? { r: num("row", to[1]), c: num("col", to[1]), dx: Math.round(num("colOff", to[1]) / EMU), dy: Math.round(num("rowOff", to[1]) / EMU) } : null;
      charts.push({ ...chart, anchor, ...(end && !ext ? { to: end } : {}), w: Math.min(1200, Math.max(200, w)), h: Math.min(900, Math.max(150, h)) });
    }
    if (charts.length) result[unxml(name[1])] = charts;
  }
  return { charts: result, skipped };
}

// One chart part → a Kowari chart ({ type, horizontal, stacked, title, range, headers, seriesIn, legend })
export function chartFromXml(xml, ownSheet, unxml = (s) => s) {
  const plot = /<c:(barChart|bar3DChart|lineChart|line3DChart|areaChart|area3DChart|pieChart|pie3DChart|doughnutChart|scatterChart)>([\s\S]*?)<\/c:\1>/.exec(xml);
  if (!plot) return null;
  const type = KINDS[plot[1]];
  const body = plot[2];
  const f = (s) => { const m = /<c:f>([^<]*)<\/c:f>/.exec(s); return m ? unxml(m[1]).replace(/\$/g, "") : null; };
  const series = [...body.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((m) => {
    const s = m[1];
    const tx = /<c:tx>([\s\S]*?)<\/c:tx>/.exec(s);
    const cat = /<c:(cat|xVal)>([\s\S]*?)<\/c:\1>/.exec(s);
    const val = /<c:(val|yVal)>([\s\S]*?)<\/c:\1>/.exec(s);
    return { name: tx ? f(tx[1]) : null, cat: cat ? f(cat[2]) : null, val: val ? f(val[2]) : null };
  });
  if (!series.length || series.some((s) => !s.val)) return null;
  const rg = (ref) => parseRange(ref || "");
  const vals = series.map((s) => rg(s.val));
  if (vals.some((v) => !v)) return null;
  const vertical = vals.every((v) => v.c1 === v.c2);
  const horizontalSeries = vals.every((v) => v.r1 === v.r2);
  if (!vertical && !horizontalSeries) return null;
  // Names directly above (or left of) the values make the first row (column) the headers
  const names = series.map((s) => rg(s.name));
  const headers = names.every((n, i) => n && (vertical ? n.c1 === vals[i].c1 && n.r1 === vals[i].r1 - 1 : n.r1 === vals[i].r1 && n.c1 === vals[i].c1 - 1));
  const grow = (v) => (headers ? (vertical ? { ...v, r1: v.r1 - 1 } : { ...v, c1: v.c1 - 1 }) : v);
  const text = (v) => { const sheet = v.sheet && v.sheet.toLowerCase() !== ownSheet.toLowerCase() ? quoteSheet(v.sheet) + "!" : ""; return `${sheet}${colName(v.c1)}${v.r1 + 1}:${colName(v.c2)}${v.r2 + 1}`; };
  const cat = rg(series[0].cat);
  const areas = [...(cat ? [grow(cat)] : []), ...vals.map(grow)];
  // Join neighbouring areas (A1:A5 and B1:B5 → A1:B5), as Kowari writes them
  const joined = [];
  for (const a of areas) {
    const last = joined[joined.length - 1];
    if (last && last.sheet === a.sheet && vertical && last.r1 === a.r1 && last.r2 === a.r2 && last.c2 + 1 === a.c1) last.c2 = a.c2;
    else if (last && last.sheet === a.sheet && !vertical && last.c1 === a.c1 && last.c2 === a.c2 && last.r2 + 1 === a.r1) last.r2 = a.r2;
    else joined.push({ ...a });
  }
  const title = /<c:title>[\s\S]*?<\/c:title>/.exec(xml);
  const titleText = title ? [...title[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unxml(m[1])).join("") : "";
  return {
    type: type === "bar" ? "bar" : type,
    horizontal: type === "bar" && /<c:barDir val="bar"\/>/.test(body),
    stacked: /<c:grouping val="(stacked|percentStacked)"\/>/.test(body),
    title: titleText.slice(0, 120), range: joined.map(text).join(","), headers, seriesIn: vertical ? "cols" : "rows",
    legend: /<c:legend>/.test(xml),
  };
}
