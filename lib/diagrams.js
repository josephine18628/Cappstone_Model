// Diagrams rendered by Kroki (https://kroki.io). Access works like documents and files: the owner,
// or teammates assigned to the diagram's project.
import { visibleProject } from "./team.js";
import { cacheKey } from "./papers/util.js";

export const MAX_SOURCE = 80_000;
export const MAX_DIAGRAMS = 300;
const KROKI = "https://kroki.io";

// Diagram languages offered, with a starter that fits a capstone report
export const TYPES = {
  mermaid: "Mermaid", plantuml: "PlantUML", c4plantuml: "C4 (PlantUML)", graphviz: "Graphviz", d2: "D2", dbml: "DBML",
  erd: "ERD", nomnoml: "Nomnoml", bpmn: "BPMN", vegalite: "Vega-Lite", wavedrom: "WaveDrom", svgbob: "Svgbob", excalidraw: "Excalidraw",
};

export async function diagramAccess(env, id, user) {
  const diagram = await env.DB.prepare("SELECT * FROM diagrams WHERE id = ?").bind(id).first();
  if (!diagram) return null;
  if (diagram.owner_id === user.id) return { diagram, role: "owner" };
  if (diagram.project_id && (await visibleProject(env, diagram.project_id, user))) return { diagram, role: "editor" };
  return null;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Render through Kroki. Identical sources come from the cache. Returns { svg } or { error }.
export async function render(type, source) {
  if (!TYPES[type]) return { error: "Choose a diagram type." };
  if (!source.trim()) return { error: "Write the diagram first." };
  if (source.length > MAX_SOURCE) return { error: "This diagram is too long to render." };
  const key = cacheKey(`kroki/${type}/${await sha256Hex(source)}.svg`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return { svg: await hit.text() };
  let res;
  try {
    res = await fetch(`${KROKI}/${type}/svg`, { method: "POST", headers: { "Content-Type": "text/plain", Accept: "image/svg+xml" }, body: source, signal: AbortSignal.timeout(15000) });
  } catch {
    return { error: "The diagram service didn't respond. Try again in a moment." };
  }
  const text = await res.text();
  if (!res.ok) {
    // Kroki explains syntax errors in plain text; keep the useful first lines
    const message = text.replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).join("\n").slice(0, 600);
    return { error: message || "The diagram couldn't be drawn. Check the syntax.", syntax: res.status === 400 };
  }
  if (!/<svg[\s>]/i.test(text)) return { error: "The diagram service returned something unexpected." };
  await cache.put(key, new Response(text, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=2592000" } }));
  return { svg: text };
}

export const shapeDiagram = (d, extra = {}) => ({
  id: d.id, title: d.title, type: d.type, projectId: d.project_id, createdAt: d.created_at, updatedAt: d.updated_at, ...extra,
});
