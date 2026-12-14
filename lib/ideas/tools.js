// The idea agent's tools, built on Kowari's research and dataset search. The agent pipeline receives
// these as plain functions, so tests can swap in fakes.
import { search, parsePaperId, resolve, coreFullText } from "../papers/index.js";
import { readFullText, abstractSignals } from "../papers/extract.js";
import { searchDatasets } from "../datasets/index.js";
import { searchRepos, hasGitHubToken } from "../github.js";
import { chat, MODELS } from "../ai.js";

function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// PDFs: Workers AI's document conversion turns a text PDF into text; scanned pages (embedded JPEGs) are
// transcribed by a vision-capable model, the server-side counterpart of the reader's in-browser OCR
function pdfReaders(env, meta) {
  if (!env.AI) return {};
  return {
    async toMarkdown(bytes) {
      const [result] = await env.AI.toMarkdown([{ name: "paper.pdf", blob: new Blob([bytes], { type: "application/pdf" }) }]);
      return result && result.format === "markdown" ? result.data : "";
    },
    async ocrImages(jpegs) {
      const pages = await Promise.all(jpegs.slice(0, 4).map(async (jpeg) => {
        try {
          const out = await chat(env, {
            model: MODELS.fallback,
            messages: [{ role: "user", content: [
              { type: "text", text: "Transcribe all the text on this scanned page exactly, keeping each heading on its own line. Output only the text." },
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${toBase64(jpeg)}` } },
            ] }],
            temperature: 0,
            maxTokens: 1800,
            meta: { ...meta, purpose: "ocr" },
          });
          return out.text || "";
        } catch {
          return "";
        }
      }));
      return pages.join("\n\n");
    },
  };
}

// Scholarly sources only (Hugging Face's paper feed is about trending ML, not breadth)
const PAPER_SOURCES = ["openalex", "semanticscholar", "arxiv", "crossref", "europepmc", "core"];

export function realTools(env, meta = {}) {
  const pdf = pdfReaders(env, meta);
  return {
    async searchPapers(query, fromYear) {
      const { results } = await search(query, PAPER_SOURCES, env, 6, { timeoutMs: 8000 });
      return results.filter((p) => !fromYear || !p.year || p.year >= fromYear).slice(0, 18);
    },

    // The abstract plus the conclusion / future work / limitations from the best structured full text
    async readPaper(id) {
      const parsed = parsePaperId(id);
      if (!parsed) return null;
      const paper = await resolve(parsed, env);
      if (!paper) return null;
      const full = await readFullText(paper, { coreFullText: (coreId) => coreFullText(coreId, env), ...pdf, timeoutMs: 9000 });
      const fromAbstract = abstractSignals(paper.abstract);
      return {
        abstract: paper.abstract || "",
        conclusion: full?.conclusion || null,
        futureWork: full?.futureWork || fromAbstract.futureWork,
        limitations: full?.limitations || fromAbstract.limitations,
        fullTextSource: full?.source || null,
      };
    },

    // Projects already built (GitHub); a failure (limit reached, GitHub down) never stops the research
    async searchGithub(query) {
      try {
        return await searchRepos(query, env, { limit: 4 });
      } catch {
        return [];
      }
    },
    // One search per idea at the end needs the token (GitHub allows 10 a minute without one)
    githubPerIdea: hasGitHubToken(env),

    async searchDatasets(query) {
      const { results } = await searchDatasets(query, [], env, 3);
      return results.slice(0, 8);
    },
  };
}
