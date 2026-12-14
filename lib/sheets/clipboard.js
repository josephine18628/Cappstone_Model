// Copying and pasting cells. Kowari puts three things on the clipboard: tab-separated text (for any app),
// an HTML table (keeps formatting in Excel, Google Sheets and Word), and the cells themselves (inputs, styles,
// notes) inside the HTML so a paste back into Kowari keeps formulas, moving their relative references.

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Tab-separated text, quoting values that hold tabs, newlines or quotes
export function toTSV(rows) {
  return rows.map((row) => row.map((v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join("\t")).join("\n");
}

// Tab- or comma-separated text → rows (handles quoted fields with newlines)
export function parseDelimited(text, delimiter) {
  const s = String(text).replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const d = delimiter || (s.includes("\t") || !s.includes(",") ? "\t" : ",");
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === d) { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

// cells: rows of { text (as shown), input, style, note } → an HTML table carrying Kowari's own data too
export function toHTML(cells, payload) {
  const css = (st = {}) => [
    st.b && "font-weight:700", st.i && "font-style:italic", st.u && "text-decoration:underline", st.s && "text-decoration:line-through",
    st.fc && `color:${st.fc}`, st.bg && `background:${st.bg}`, st.ha && `text-align:${st.ha}`, st.ff && `font-family:${st.ff}`, st.fs && `font-size:${st.fs}pt`,
  ].filter(Boolean).join(";");
  const body = cells.map((row) => `<tr>${row.map((c) => `<td${c && c.style ? ` style="${esc(css(c.style))}"` : ""}>${esc(c ? c.text : "")}</td>`).join("")}</tr>`).join("");
  return `<meta charset="utf-8"><table data-kowari="${esc(JSON.stringify(payload))}"><tbody>${body}</tbody></table>`;
}

// The Kowari payload inside copied HTML, if there is one
export function payloadFrom(html) {
  const m = /data-kowari="([^"]*)"/.exec(String(html || ""));
  if (!m) return null;
  try {
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  } catch {
    return null;
  }
}

// A pasted HTML table from another app → rows of { text, style } (keeps bold/italic/colours/alignment)
export function rowsFromHTML(html, parseDoc) {
  const doc = parseDoc(String(html));
  const table = doc.querySelector("table");
  if (!table) return null;
  const rows = [];
  const taken = []; // cells covered by rowspans from rows above
  table.querySelectorAll("tr").forEach((tr, r) => {
    const row = [];
    let c = 0;
    for (const td of tr.querySelectorAll("td, th")) {
      while (taken[r] && taken[r][c]) { row[c] = { text: "" }; c++; }
      const st = td.getAttribute("style") || "";
      const style = {};
      const tag = (re) => re.test(td.innerHTML);
      if (/font-weight:\s*(bold|[6-9]00)/i.test(st) || td.tagName === "TH" || tag(/^<(b|strong)>/i)) style.b = true;
      if (/font-style:\s*italic/i.test(st) || tag(/^<(i|em)>/i)) style.i = true;
      if (/text-decoration:[^;]*underline/i.test(st)) style.u = true;
      const color = /(?:^|;)\s*color:\s*([^;]+)/i.exec(st);
      const bg = /background(?:-color)?:\s*([^;]+)/i.exec(st);
      const align = /text-align:\s*(left|center|right)/i.exec(st);
      if (color && !/windowtext|black|#000(000)?\b|inherit/i.test(color[1])) style.fc = color[1].trim();
      if (bg && !/transparent|white|#fff(fff)?\b|inherit|none/i.test(bg[1])) style.bg = bg[1].trim();
      if (align) style.ha = align[1].toLowerCase();
      const text = (td.innerText !== undefined ? td.innerText : td.textContent).replace(/ /g, " ").replace(/\n+$/, "");
      row[c] = { text, ...(Object.keys(style).length ? { style } : {}) };
      const rs = Math.max(1, Number(td.getAttribute("rowspan")) || 1), cs = Math.max(1, Number(td.getAttribute("colspan")) || 1);
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) if (i || j) { (taken[r + i] = taken[r + i] || [])[c + j] = true; }
      c += cs;
    }
    rows.push(row);
  });
  return rows.length ? rows : null;
}
