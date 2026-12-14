// Markdown ⇄ Kowari document content (Tiptap/ProseMirror JSON), so agents can read and write documents
// in the format they know best. Beyond CommonMark/GFM basics (headings, emphasis, links, lists,
// quotes, code, tables, images, rules) it understands Kowari's own blocks:
//   Figure: caption text      → a numbered figure caption      Table: caption text → a table caption
//   [[toc]] [[figures]] [[tables]] → contents / list of figures / list of tables (they fill themselves in)
//   <!-- pagebreak -->        → a page break
// Heading numbers (1, 1.1 …) and caption numbers are added by the editor, so they aren't written.

const text = (t, marks) => (t ? [{ type: "text", text: t, ...(marks && marks.length ? { marks: marks.map((m) => ({ ...m })) } : {}) }] : []);
const SAFE_URL = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;

// ---------- inline ----------

const INLINE = [
  { re: /`([^`]+)`/, mark: () => ({ type: "code" }), raw: true },
  { re: /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/, image: true },
  { re: /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/, link: true },
  { re: /<(https?:\/\/[^>\s]+)>/, autolink: true },
  { re: /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/, mark: () => ({ type: "bold" }) },
  { re: /__(?=\S)([\s\S]+?)(?<=\S)__/, mark: () => ({ type: "bold" }) },
  { re: /~~(?=\S)([\s\S]+?)(?<=\S)~~/, mark: () => ({ type: "strike" }) },
  { re: /<u>([\s\S]+?)<\/u>/, mark: () => ({ type: "underline" }) },
  { re: /==(?=\S)([\s\S]+?)(?<=\S)==/, mark: () => ({ type: "highlight" }) },
  { re: /\*(?=\S)([^*]+?)(?<=\S)\*/, mark: () => ({ type: "italic" }) },
  { re: /(?<![\w])_(?=\S)([^_]+?)(?<=\S)_(?![\w])/, mark: () => ({ type: "italic" }) },
];

const unescape = (s) => s.replace(/\\([\\`*_{}[\]()#+\-.!~>|=<])/g, "$1");

export function inline(src, marks = []) {
  const out = [];
  let rest = src;
  while (rest) {
    // Hard line breaks: two spaces or a backslash before a newline
    let best = null;
    for (const rule of INLINE) {
      const m = rule.re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { rule, m };
    }
    const br = /( {2,}|\\)\n/.exec(rest);
    if (br && (!best || br.index < best.m.index)) {
      out.push(...text(unescape(rest.slice(0, br.index)).replace(/\n/g, " "), marks), { type: "hardBreak" });
      rest = rest.slice(br.index + br[0].length);
      continue;
    }
    if (!best) {
      out.push(...text(unescape(rest).replace(/\n/g, " "), marks));
      break;
    }
    const { rule, m } = best;
    if (m.index) out.push(...text(unescape(rest.slice(0, m.index)).replace(/\n/g, " "), marks));
    if (rule.raw) out.push(...text(m[1], [...marks, rule.mark()]));
    else if (rule.image) out.push(...text(m[1] || "image", marks)); // images inside a paragraph become their alt text; block images are handled below
    else if (rule.link || rule.autolink) {
      const href = rule.autolink ? m[1] : m[2];
      const label = rule.autolink ? m[1] : m[1];
      out.push(...(SAFE_URL.test(href) ? inline(label, [...marks.filter((x) => x.type !== "link"), { type: "link", attrs: { href } }]) : inline(label, marks)));
    } else out.push(...inline(m[1], [...marks.filter((x) => x.type !== rule.mark().type), rule.mark()]));
    rest = rest.slice(m.index + m[0].length);
  }
  // Merge neighbouring text with identical marks
  const merged = [];
  for (const n of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === "text" && n.type === "text" && JSON.stringify(prev.marks || []) === JSON.stringify(n.marks || [])) prev.text += n.text;
    else merged.push(n);
  }
  return merged;
}

// ---------- blocks ----------

const paragraph = (src, attrs) => ({ type: "paragraph", ...(attrs ? { attrs } : {}), content: inline(src) });
const isRule = (l) => /^ {0,3}([-*_])( *\1){2,} *$/.test(l);
const isFence = (l) => /^ {0,3}(```|~~~)/.test(l);
const listMarker = (l) => /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(l);
const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const isTableDivider = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const BLOCK_START = (l) => /^ {0,3}(#{1,6}\s|>|```|~~~)/.test(l) || isRule(l) || listMarker(l) || /^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(l) || /^\s*\[\[(toc|contents|figures|tables)\]\]\s*$/i.test(l) || /^\s*<!--\s*page\s*break\s*-->\s*$/i.test(l) || /^(Figure|Table):\s+/.test(l);

export function markdownToNodes(md) {
  const lines = String(md || "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  return blocks(lines);
}

function blocks(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    let m;
    if ((m = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      out.push({ type: "heading", attrs: { level: Math.min(4, m[1].length) }, content: inline(m[2]) });
      i++; continue;
    }
    if (isFence(line)) {
      const fence = line.trim().slice(0, 3);
      const language = line.trim().slice(3).trim() || null;
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
      i++;
      out.push({ type: "codeBlock", ...(language ? { attrs: { language } } : {}), content: body.length ? [{ type: "text", text: body.join("\n") }] : [] });
      continue;
    }
    if (isRule(line)) { out.push({ type: "horizontalRule" }); i++; continue; }
    if (/^\s*<!--\s*page\s*break\s*-->\s*$/i.test(line)) { out.push({ type: "pageBreak" }); i++; continue; }
    if ((m = /^\s*\[\[(toc|contents|figures|tables)\]\]\s*$/i.exec(line))) {
      const kind = m[1].toLowerCase() === "toc" ? "contents" : m[1].toLowerCase();
      out.push({ type: "tocBlock", attrs: { kind } });
      i++; continue;
    }
    if ((m = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/.exec(line))) {
      if (/^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,)/i.test(m[2])) out.push({ type: "image", attrs: { src: m[2], alt: m[1] || null, title: m[3] || null } });
      i++; continue;
    }
    if ((m = /^(Figure|Table):\s+(.*)$/.exec(line))) {
      out.push(paragraph(m[2], { kind: m[1].toLowerCase(), textAlign: "center" }));
      i++; continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const body = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^ {0,3}> ?/, ""));
      out.push({ type: "blockquote", content: blocks(body) });
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]));
      const cell = (type, c) => ({ type, content: [paragraph(c)] });
      out.push({
        type: "table",
        content: [
          { type: "tableRow", content: head.map((c) => cell("tableHeader", c)) },
          ...rows.map((r) => ({ type: "tableRow", content: head.map((_, k) => cell("tableCell", r[k] || "")) })),
        ],
      });
      continue;
    }
    if (listMarker(line)) {
      const [node, next] = list(lines, i);
      out.push(node);
      i = next;
      continue;
    }
    // Paragraph: until a blank line or the start of another block
    const body = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !BLOCK_START(lines[i]) && !(isTableRow(lines[i]) && lines[i + 1] && isTableDivider(lines[i + 1]))) body.push(lines[i++].replace(/^\s+/, ""));
    out.push(paragraph(body.join("\n")));
  }
  return out;
}

// A list and its nested lists, by indentation
function list(lines, start) {
  const first = listMarker(lines[start]);
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = listMarker(lines[i]);
    if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) {
      if (m && m[1].length > indent && items.length) {
        // A nested list belongs to the previous item
        const [nested, next] = list(lines, i);
        items[items.length - 1].content.push(nested);
        i = next;
        continue;
      }
      if (!lines[i].trim() && listMarker(lines[i + 1] || "") && listMarker(lines[i + 1])[1].length >= indent) { i++; continue; }
      // Continuation lines of the item's paragraph
      if (lines[i].trim() && items.length && /^\s+/.test(lines[i]) && !m) {
        const para = items[items.length - 1].content[0];
        para.content.push(...inline(" " + lines[i].trim()));
        i++;
        continue;
      }
      break;
    }
    const checked = /^\[([ xX])\]\s+/.exec(m[3]);
    const label = checked ? m[3].slice(checked[0].length) : m[3];
    items.push({ type: "listItem", content: [paragraph((checked ? (checked[1] === " " ? "☐ " : "☑ ") : "") + label)] });
    i++;
  }
  const node = { type: ordered ? "orderedList" : "bulletList", content: items };
  if (ordered && Number.parseInt(first[2], 10) !== 1) node.attrs = { start: Number.parseInt(first[2], 10) };
  return [node, i];
}

// ---------- back to markdown ----------

const escapeText = (s) => s.replace(/([\\`*_[\]<>|~=])/g, "\\$1").replace(/^(#{1,6}\s|[-+]\s|\d+\.\s|>)/, "\\$1");

function inlineMd(nodes) {
  return (nodes || []).map((n) => {
    if (n.type === "hardBreak") return "  \n";
    if (n.type === "image") return `![${n.attrs?.alt || ""}](${n.attrs?.src || ""})`;
    if (n.type !== "text") return "";
    const marks = n.marks || [];
    const code = marks.some((m) => m.type === "code");
    let t = code ? `\`${n.text}\`` : escapeText(n.text);
    for (const m of marks) {
      if (m.type === "bold") t = `**${t}**`;
      else if (m.type === "italic") t = `*${t}*`;
      else if (m.type === "strike") t = `~~${t}~~`;
      else if (m.type === "underline") t = `<u>${t}</u>`;
      else if (m.type === "highlight") t = `==${t}==`;
    }
    const link = marks.find((m) => m.type === "link");
    return link ? `[${t}](${link.attrs?.href || ""})` : t;
  }).join("");
}

const plainText = (node) => (node.type === "text" ? node.text : (node.content || []).map(plainText).join(""));

function blockMd(node, depth = 0) {
  const pad = "  ".repeat(depth);
  switch (node.type) {
    case "heading": return `${"#".repeat(node.attrs?.level || 1)} ${inlineMd(node.content)}`;
    case "paragraph": {
      const kind = node.attrs?.kind;
      if (kind === "figure") return `Figure: ${inlineMd(node.content)}`;
      if (kind === "table") return `Table: ${inlineMd(node.content)}`;
      return inlineMd(node.content);
    }
    case "blockquote": return (node.content || []).map((c) => blockMd(c)).join("\n\n").split("\n").map((l) => `> ${l}`).join("\n");
    case "codeBlock": return `\`\`\`${node.attrs?.language || ""}\n${plainText(node)}\n\`\`\``;
    case "horizontalRule": return "---";
    case "pageBreak": return "<!-- pagebreak -->";
    case "tocBlock": return node.attrs?.kind === "figures" ? "[[figures]]" : node.attrs?.kind === "tables" ? "[[tables]]" : "[[toc]]";
    case "image": {
      const src = String(node.attrs?.src || "");
      // Embedded images are large: show that one is there without the data
      return `![${node.attrs?.alt || ""}](${src.startsWith("data:") ? "embedded-image" : src})`;
    }
    case "bulletList": case "orderedList": {
      let n = node.attrs?.start || 1;
      return (node.content || []).map((item) => {
        const marker = node.type === "orderedList" ? `${n++}.` : "-";
        const [first, ...rest] = item.content || [];
        const head = `${pad}${marker} ${first ? (first.type === "paragraph" ? inlineMd(first.content) : blockMd(first)) : ""}`;
        const tail = rest.map((c) => (c.type === "bulletList" || c.type === "orderedList" ? blockMd(c, depth + 1) : `${pad}  ${blockMd(c)}`));
        return [head, ...tail].join("\n");
      }).join("\n");
    }
    case "table": {
      const rows = (node.content || []).map((r) => (r.content || []).map((c) => (c.content || []).map((p) => inlineMd(p.content)).join(" ").replace(/\|/g, "\\|")));
      if (!rows.length) return "";
      const width = Math.max(...rows.map((r) => r.length));
      const line = (r) => `| ${Array.from({ length: width }, (_, k) => r[k] || "").join(" | ")} |`;
      return [line(rows[0]), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
    }
  }
  return node.content ? (node.content || []).map((c) => blockMd(c, depth)).join("\n\n") : "";
}

export function nodesToMarkdown(nodes) {
  return (nodes || []).map((n) => blockMd(n)).filter((s) => s !== "").join("\n\n");
}
