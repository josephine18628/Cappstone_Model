// The idea agent's tools, built on Kowari's research and dataset search. The agent pipeline receives
// these as plain functions, so tests can swap in fakes.
import { search, parsePaperId, resolve, coreFullText } from "../papers/index.js";
import { readFullText, abstractSignals } from "../papers/extract.js";
import { searchDatasets } from "../datasets/index.js";

// Scholarly sources only (Hugging Face's paper feed is about trending ML, not breadth)
const PAPER_SOURCES = ["openalex", "semanticscholar", "arxiv", "crossref", "europepmc", "core"];

export function realTools(env) {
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
      const full = await readFullText(paper, { coreFullText: (coreId) => coreFullText(coreId, env), timeoutMs: 9000 });
      const fromAbstract = abstractSignals(paper.abstract);
      return {
        abstract: paper.abstract || "",
        conclusion: full?.conclusion || null,
        futureWork: full?.futureWork || fromAbstract.futureWork,
        limitations: full?.limitations || fromAbstract.limitations,
        fullTextSource: full?.source || null,
      };
    },

    async searchDatasets(query) {
      const { results } = await searchDatasets(query, [], env, 3);
      return results.slice(0, 8);
    },
  };
}
