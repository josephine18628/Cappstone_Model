// Hugging Face Papers API (arXiv papers with community data)
import { getJson, clean, normalizeArxivId, yearFrom } from "./util.js";

const API = "https://huggingface.co/api";

function normalize(p) {
  const arxivId = normalizeArxivId(p.id);
  return {
    title: clean(p.title),
    authors: (p.authors || []).map((a) => clean(a.name)).filter(Boolean),
    date: (p.publishedAt || "").slice(0, 10),
    year: yearFrom(p.publishedAt),
    venue: "arXiv",
    abstract: clean(p.summary),
    arxivId,
    url: `https://huggingface.co/papers/${arxivId}`,
    pdfUrl: arxivId ? `https://arxiv.org/pdf/${arxivId}` : "",
    isOpenAccess: true,
    hf: {
      upvotes: p.upvotes ?? 0,
      aiSummary: clean(p.ai_summary),
      keywords: Array.isArray(p.ai_keywords) ? p.ai_keywords.slice(0, 10) : [],
      githubRepo: p.githubRepo || "",
      githubStars: p.githubStars ?? null,
      projectPage: p.projectPage || "",
    },
  };
}

export async function search(query, limit = 10) {
  const data = await getJson(`${API}/papers/search?q=${encodeURIComponent(query)}&limit=${limit}`, { ttl: 3600 });
  return data.map((r) => normalize(r.paper || r)).filter((p) => p.arxivId);
}

export async function byArxiv(arxivId) {
  return normalize(await getJson(`${API}/papers/${encodeURIComponent(arxivId)}`, { ttl: 21600 }));
}

// Models, datasets and Spaces that cite this paper
export async function repos(arxivId) {
  const data = await getJson(`${API}/arxiv/${encodeURIComponent(arxivId)}/repos`, { ttl: 21600 });
  const pick = (list = []) => list.slice(0, 6).map((r) => ({ id: r.id, likes: r.likes ?? 0, downloads: r.downloads ?? null }));
  return {
    models: pick(data.models),
    datasets: pick(data.datasets),
    spaces: pick(data.spaces),
    counts: { models: (data.models || []).length, datasets: (data.datasets || []).length, spaces: (data.spaces || []).length },
  };
}

export async function trending(limit = 12) {
  const data = await getJson(`${API}/daily_papers?limit=${limit}`, { ttl: 1800 });
  return data.map((d) => normalize({ ...d.paper, ai_summary: d.paper.ai_summary })).filter((p) => p.arxivId);
}
