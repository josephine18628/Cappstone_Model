// Export a Kowari document to a real Word file (.docx) with the `docx` library.
// Headings keep their automatic numbers, the contents becomes Word's own (clickable) contents field,
// and documents with a cover get Word sections: no page number, roman front matter, arabic from Chapter 1.
import {
  AlignmentType, Document, ExternalHyperlink, Footer, HeadingLevel, ImageRun, LevelFormat, NumberFormat,
  Packer, PageBreak, PageNumber, Paragraph, ShadingType, Table, TableCell, TableOfContents, TableRow,
  TextRun, WidthType, BorderStyle,
} from "docx";

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };

// "14pt" / "18px" → half-points for Word
function halfPoints(size) {
  const m = /^([\d.]+)(pt|px)?$/.exec(String(size || "").trim());
  if (!m) return undefined;
  const pt = m[2] === "px" ? Number(m[1]) * 0.75 : Number(m[1]);
  return Math.round(pt * 2);
}
const hex = (color) => {
  const c = String(color || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.slice(1);
  if (/^#[0-9a-f]{3}$/i.test(c)) return [...c.slice(1)].map((x) => x + x).join("");
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c);
  return rgb ? rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("") : undefined;
};

function runOptions(marks = []) {
  const o = {};
  for (const m of marks) {
    if (m.type === "bold") o.bold = true;
    else if (m.type === "italic") o.italics = true;
    else if (m.type === "underline") o.underline = {};
    else if (m.type === "strike") o.strike = true;
    else if (m.type === "superscript") o.superScript = true;
    else if (m.type === "subscript") o.subScript = true;
    else if (m.type === "code") o.font = "Courier New";
    else if (m.type === "highlight") o.shading = { type: ShadingType.CLEAR, fill: hex(m.attrs?.color) || "FFF3A0", color: "auto" };
    else if (m.type === "textStyle") {
      if (m.attrs?.color) o.color = hex(m.attrs.color);
      if (m.attrs?.fontFamily) o.font = m.attrs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
      if (m.attrs?.fontSize) o.size = halfPoints(m.attrs.fontSize);
    }
  }
  return o;
}

// Word can't show SVG on its own, so diagrams are drawn to a sharp PNG first
async function svgToPng(svgText) {
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, img.naturalWidth * scale);
    canvas.height = Math.max(1, img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "png", width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function imageBytes(src) {
  try {
    if (src.startsWith("data:image/svg+xml")) {
      const [head, data] = src.split(",");
      const text = /;base64/.test(head) ? new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))) : decodeURIComponent(data);
      return await svgToPng(text);
    }
    if (src.startsWith("data:")) {
      const [head, data] = src.split(",");
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      return { bytes, type: /png/.test(head) ? "png" : /gif/.test(head) ? "gif" : "jpg" };
    }
    const res = await fetch(src, { credentials: "same-origin" });
    if (!res.ok) return null;
    const type = res.headers.get("Content-Type") || "";
    return { bytes: new Uint8Array(await res.arrayBuffer()), type: /png/.test(type) ? "png" : /gif/.test(type) ? "gif" : "jpg" };
  } catch {
    return null; // e.g. another site's image without CORS: left out
  }
}

async function imageSize(bytes, type) {
  try {
    const url = URL.createObjectURL(new Blob([bytes], { type: `image/${type === "jpg" ? "jpeg" : type}` }));
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    URL.revokeObjectURL(url);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    return { width: 400, height: 300 };
  }
}

export async function exportDocx({ json, meta, outline }) {
  const ashesi = meta.style === "ashesi";
  const headings = new Map(outline.headings.map((h) => [h.uid, h]));
  const captions = new Map(outline.captions.map((c) => [c.uid, c]));

  const inline = (content = []) => content.flatMap((n) => {
    if (n.type === "hardBreak") return [new TextRun({ break: 1 })];
    if (n.type !== "text") return [];
    const link = (n.marks || []).find((m) => m.type === "link");
    const run = new TextRun({ text: n.text, ...runOptions(n.marks), ...(link ? { style: "Hyperlink" } : {}) });
    return link && /^(https?:|mailto:)/i.test(link.attrs.href) ? [new ExternalHyperlink({ link: link.attrs.href, children: [run] })] : [run];
  });

  const listText = (kind) => {
    const entries = kind === "figures" ? outline.captions.filter((c) => c.kind === "figure") : outline.captions.filter((c) => c.kind === "table");
    if (!entries.length) return [new Paragraph({ children: [new TextRun({ text: `No ${kind} yet.`, italics: true })] })];
    return entries.map((e) => new Paragraph({ children: [new TextRun({ text: `${e.label} `, bold: true }), new TextRun(e.text)] }));
  };

  async function block(n, list) {
    const a = n.attrs || {};
    switch (n.type) {
      case "paragraph": {
        const cap = (a.kind === "figure" || a.kind === "table") && captions.get(a.uid);
        const children = cap ? [new TextRun({ text: `${cap.label} `, bold: true }), ...inline(n.content)] : inline(n.content);
        return [new Paragraph({
          children,
          alignment: ALIGN[a.textAlign] || (ashesi && !a.kind && !list ? AlignmentType.JUSTIFIED : undefined),
          ...(list ? (list.ordered ? { numbering: { reference: "ordered", level: list.level } } : { bullet: { level: list.level } }) : {}),
          ...(a.lineHeight ? { spacing: { line: Math.round(Number(a.lineHeight) * 240) || undefined } } : {}),
        })];
      }
      case "heading": {
        const h = headings.get(a.uid);
        const label = h && h.label ? `${h.label} ` : "";
        return [new Paragraph({ heading: HEADINGS[a.level - 1], alignment: ALIGN[a.textAlign], children: [...(label ? [new TextRun(label)] : []), ...inline(n.content)] })];
      }
      case "bulletList":
      case "orderedList": {
        const level = list ? Math.min(list.level + 1, 8) : 0;
        const out = [];
        for (const item of n.content || []) for (const child of item.content || []) out.push(...(await block(child, { ordered: n.type === "orderedList", level })));
        return out;
      }
      case "blockquote": {
        const out = [];
        for (const child of n.content || []) out.push(...(await block(child, list)));
        return out;
      }
      case "codeBlock":
        return [new Paragraph({ children: [new TextRun({ text: (n.content || []).map((t) => t.text).join(""), font: "Courier New", size: 20 })] })];
      case "horizontalRule":
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } }, children: [] })];
      case "pageBreak":
        return [new Paragraph({ children: [new PageBreak()] })];
      case "tocBlock":
        if (a.kind === "contents") return [new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-4" })];
        return listText(a.kind);
      case "image": {
        if (!a.src) return [];
        const img = await imageBytes(a.src);
        if (!img) return [new Paragraph({ children: [new TextRun({ text: `[Image: ${a.alt || a.src}]`, italics: true })] })];
        const size = img.width ? { width: img.width, height: img.height } : await imageSize(img.bytes, img.type);
        const maxWidth = String(a.src).endsWith("/ashesi-logo.png") ? 200 : 600; // px at 96 dpi
        const scale = Math.min(1, maxWidth / size.width);
        return [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: img.type, data: img.bytes, transformation: { width: Math.round(size.width * scale), height: Math.round(size.height * scale) } })] })];
      }
      case "table":
        return [new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: await Promise.all((n.content || []).map(async (row) => new TableRow({
            children: await Promise.all((row.content || []).map(async (cell) => {
              const paras = [];
              for (const child of cell.content || []) paras.push(...(await block(child)));
              return new TableCell({ columnSpan: cell.attrs?.colspan > 1 ? cell.attrs.colspan : undefined, shading: cell.type === "tableHeader" ? { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" } : undefined, children: paras.length ? paras : [new Paragraph("")] });
            })),
          }))),
        })];
      default:
        return [];
    }
  }

  // Same split as the PDF export: cover / front matter / main body
  const nodes = json.content || [];
  let coverEnd = -1;
  if (meta.cover) {
    const firstHeading = nodes.findIndex((n) => n.type === "heading");
    for (let i = 0; i < (firstHeading === -1 ? nodes.length : firstHeading); i++) if (nodes[i].type === "pageBreak") coverEnd = i;
  }
  const firstChapter = meta.numbering && meta.numbering !== "none"
    ? nodes.findIndex((n, i) => i > coverEnd && n.type === "heading" && n.attrs.level === 1 && n.attrs.numbered !== false)
    : -1;
  const parts = [];
  if (coverEnd > 0) parts.push({ nodes: nodes.slice(0, coverEnd), numbers: null });
  const frontStart = coverEnd > 0 ? coverEnd + 1 : 0;
  if (firstChapter > -1) {
    const front = nodes.slice(frontStart, firstChapter);
    if (front.length) parts.push({ nodes: front, numbers: NumberFormat.LOWER_ROMAN });
    parts.push({ nodes: nodes.slice(firstChapter), numbers: NumberFormat.DECIMAL });
  } else {
    parts.push({ nodes: nodes.slice(frontStart), numbers: coverEnd > 0 ? NumberFormat.DECIMAL : null });
  }

  const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] });
  const sections = [];
  for (const part of parts) {
    // A page break right before a section break would leave a blank page
    const partNodes = part.nodes.slice();
    while (partNodes.length && partNodes[partNodes.length - 1].type === "pageBreak") partNodes.pop();
    const children = [];
    for (const n of partNodes) children.push(...(await block(n)));
    sections.push({
      properties: {
        page: {
          size: { width: 11906, height: 16838 }, // A4 in twips
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          ...(part.numbers ? { pageNumbers: { start: 1, formatType: part.numbers } } : {}),
        },
      },
      footers: part.numbers ? { default: footer } : undefined,
      children: children.length ? children : [new Paragraph("")],
    });
  }

  const font = ashesi ? "Times New Roman" : "Calibri";
  const doc = new Document({
    creator: "Kowari",
    title: meta.title || "Document",
    features: { updateFields: true }, // Word fills in the contents and page numbers when the file opens
    numbering: {
      config: [{
        reference: "ordered",
        levels: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((level) => ({ level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })),
      }],
    },
    styles: {
      default: {
        document: { run: { font, size: ashesi ? 24 : 22 }, paragraph: { spacing: { line: ashesi ? 360 : 276, after: 120 } } },
        heading1: { run: { font, size: 32, bold: true, color: "000000" }, paragraph: { spacing: { before: 240, after: 240 } } },
        heading2: { run: { font, size: 28, bold: true, color: "000000" }, paragraph: { spacing: { before: 240, after: 120 } } },
        heading3: { run: { font, size: 24, bold: true, color: "000000" }, paragraph: { spacing: { before: 200, after: 100 } } },
        heading4: { run: { font, size: 24, bold: true, italics: true, color: "000000" }, paragraph: { spacing: { before: 160, after: 80 } } },
      },
    },
    sections,
  });
  return Packer.toBlob(doc);
}
