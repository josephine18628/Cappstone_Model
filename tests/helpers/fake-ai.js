// A scripted stand-in for lib/ai.js: answers by "purpose" (plan, screen, agent, ideas:<track>, coach, ...).
// Each handler receives the request and returns the JSON (for chatJson) or { text, toolCalls } (for chat).
import { parseJson } from "../../lib/ai.js";

export function fakeAi(handlers) {
  const calls = [];
  const pick = (options) => {
    const purpose = options.meta?.purpose || "";
    const handler = handlers[purpose] || handlers[purpose.split(":")[0]];
    if (!handler) throw new Error(`No fake for purpose "${purpose}"`);
    return handler;
  };
  return {
    MODELS: { fast: "fast", deep: "deep", fallback: "fallback" },
    calls,
    async chatJson(env, options) {
      calls.push({ kind: "json", purpose: options.meta?.purpose, options });
      const out = await pick(options)(options);
      if (out instanceof Error) throw out;
      const value = typeof out === "string" ? parseJson(out) : out;
      if (!value || (options.validate && !options.validate(value))) throw new Error("invalid");
      return { json: value, text: JSON.stringify(value), toolCalls: [] };
    },
    async chat(env, options) {
      calls.push({ kind: "chat", purpose: options.meta?.purpose, options });
      const out = await pick(options)(options);
      if (out instanceof Error) throw out;
      return { text: out.text || "", toolCalls: out.toolCalls || [] };
    },
  };
}

export const paper = (n, extra = {}) => ({
  id: `doi:10.1000/p${n}`,
  title: `Paper ${n} about low-resource speech`,
  year: 2020 + (n % 5),
  abstract: `Abstract ${n}. We study Twi speech recognition. Future work should extend to classroom speech.`,
  authors: [`Author ${n}`],
  venue: "Venue",
  sourceLabels: ["OpenAlex"],
  citations: n,
  ...extra,
});

export function fakeTools({ papers = 12, failRead = false } = {}) {
  const log = [];
  return {
    log,
    async searchPapers(query) {
      log.push(["search", query]);
      const base = query.length % 3;
      return Array.from({ length: papers }, (_, i) => paper(base + i + 1));
    },
    async readPaper(id) {
      log.push(["read", id]);
      if (failRead) throw new Error("unreachable");
      return { abstract: "Full abstract", conclusion: `Conclusion of ${id}`, futureWork: `Future work for ${id}: classroom speech.`, limitations: "Only read speech.", fullTextSource: "arXiv HTML" };
    },
    async searchDatasets(query) {
      log.push(["datasets", query]);
      return [{ id: `zenodo:${query.length}`, title: `Dataset for ${query}`, sourceLabel: "Zenodo", description: "Speech recordings" }];
    },
  };
}
