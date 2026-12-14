// Shared by the dataset sources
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
