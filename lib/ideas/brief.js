// The idea coach's working memory: the "brief" (what we know about the student and what they want),
// how much of it is covered, and the checks every generated idea must pass. Pure functions, unit-tested.

export const TRACKS = {
  applied: {
    label: "Applied",
    short: "Build something that works for real users",
    definition: "Design and build a working system, product or tool that solves a real problem for real users, evaluated by how well it works (usability, accuracy, performance, adoption).",
  },
  entrepreneurship: {
    label: "Entrepreneurship",
    short: "Start a venture: customers, value, business model",
    definition: "Develop a venture: a validated customer problem, a value proposition, a business model and evidence of demand (interviews, pilots, pre-sales). An MVP may be built, but the contribution is the validated business.",
  },
  thesis: {
    label: "Thesis",
    short: "Answer a research question with new knowledge",
    definition: "Answer a clear research question and produce new knowledge: hypotheses, a rigorous method (experiments, studies, analysis) and a contribution to the literature. Software may be built, but only to support the research.",
  },
};
export const TRACK_IDS = Object.keys(TRACKS);

// What the coach tries to learn, in rough order. Coverage scores: 0 unknown, 1 partial, 2 clear.
export const DIMENSIONS = {
  interests: "Topics and fields they're drawn to, confirmed or updated from their profile",
  motivation: "Why it matters to them: problems they've personally seen, people they want to help, what they'd be proud of",
  domain: "The setting and users: community, country, industry, who exactly benefits",
  track: "Applied, entrepreneurship or thesis, and why",
  skills: "What they can already do: languages, frameworks, ML/data, hardware, research methods, design",
  constraints: "Time available, team size, budget, data access, compute, supervisor or school requirements",
  goals: "What they want out of it: a job, a startup, grad school, a publication, learning something new",
  avoid: "What they don't want: topics, tech or kinds of work they'd rather not do",
};

export const EMPTY_BRIEF = {
  summary: "",
  interests: [],
  motivation: [],
  problems_seen: [],
  domains: [],
  target_users: [],
  context: "",
  tracks: [],
  skills: [],
  experience: "",
  constraints: { timeline_months: null, team_size: null, budget: "", data_access: "", compute: "", requirements: "" },
  goals: [],
  avoid: [],
  existing_idea: null,
  notes: [],
};

const str = (v, max = 400) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v, max = 12, len = 160) => {
  const out = [];
  for (const item of Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []) {
    const s = str(item, len);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, max);
};
const num = (v, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : null;
};

// Merge the model's updated brief over the stored one. Lists are unioned (nothing the student said is lost),
// scalars are replaced only by non-empty values, and everything is cleaned and size-limited.
export function mergeBrief(current, update) {
  const base = { ...EMPTY_BRIEF, ...(current || {}), constraints: { ...EMPTY_BRIEF.constraints, ...((current || {}).constraints || {}) } };
  if (!update || typeof update !== "object") return base;
  const out = { ...base, constraints: { ...base.constraints } };
  for (const key of ["interests", "motivation", "problems_seen", "domains", "target_users", "skills", "goals", "avoid", "notes"]) {
    if (update[key] !== undefined) out[key] = list([...base[key], ...list(update[key], 20)], key === "notes" ? 20 : 15);
  }
  if (update.tracks !== undefined) {
    const tracks = list(update.tracks).map((t) => t.toLowerCase()).filter((t) => TRACK_IDS.includes(t));
    if (tracks.length) out.tracks = tracks;
  }
  for (const key of ["summary", "context", "experience"]) if (str(update[key])) out[key] = str(update[key], key === "summary" ? 900 : 400);
  const c = update.constraints;
  if (c && typeof c === "object") {
    if (num(c.timeline_months, 0.5, 36) !== null) out.constraints.timeline_months = num(c.timeline_months, 0.5, 36);
    if (num(c.team_size, 1, 20) !== null) out.constraints.team_size = num(c.team_size, 1, 20);
    for (const k of ["budget", "data_access", "compute", "requirements"]) if (str(c[k])) out.constraints[k] = str(c[k], 300);
  }
  if (update.existing_idea && typeof update.existing_idea === "object") {
    const e = update.existing_idea;
    const merged = { ...(base.existing_idea || {}) };
    for (const k of ["summary", "problem", "users", "solution", "unsure_about"]) if (str(e[k])) merged[k] = str(e[k], 600);
    if (Object.keys(merged).length) out.existing_idea = merged;
  }
  return out;
}

export function cleanCoverage(value) {
  const out = {};
  for (const key of Object.keys(DIMENSIONS)) {
    const n = Number(value && value[key]);
    out[key] = n >= 2 ? 2 : n >= 1 ? 1 : 0;
  }
  return out;
}

// Enough to search well: the essentials are clear and most of the rest is at least partly known
export function readiness(coverage, turns) {
  const c = cleanCoverage(coverage);
  const essentials = ["interests", "domain", "skills", "constraints"].every((k) => c[k] >= 1) && c.interests + c.domain >= 3;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const score = total / (Object.keys(DIMENSIONS).length * 2);
  return { score: Math.round(score * 100), ready: essentials && score >= 0.55 && turns >= 3 };
}

// Seed the brief from the onboarding profile, so the coach starts by confirming rather than asking from zero
export function briefFromProfile(profile, tracks) {
  const b = mergeBrief(EMPTY_BRIEF, {});
  if (!profile) return { ...b, tracks: tracks || [] };
  return mergeBrief(b, {
    interests: profile.interests || [],
    tracks: tracks && tracks.length ? tracks : [],
    context: [profile.school && profile.school.name, profile.school && profile.school.country].filter(Boolean).join(", "),
    experience: [profile.level, profile.programme].filter(Boolean).join(", "),
    goals: (profile.goals || []).map((g) => ({ papers: "find research papers", datasets: "find datasets", ideas: "shape a project idea", writing: "write the proposal/report", diagrams: "make diagrams", team: "work with a team", milestones: "plan milestones" })[g] || g),
  });
}

// ---------- Papers ----------

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const words = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 3));

// Combine search results from several queries: one entry per paper, remembering which queries found it,
// ranked by how many angles found it, source agreement, query-word overlap, recency, citations and abstract.
export function rankPapers(groups, { now = new Date().getFullYear() } = {}) {
  const byId = new Map();
  const byTitle = new Map();
  for (const { query, results } of groups) {
    (results || []).forEach((p, rank) => {
      if (!p || !p.id || !p.title) return;
      const tkey = norm(p.title);
      const existing = byId.get(p.id) || byTitle.get(tkey);
      if (existing) {
        if (!existing.queries.includes(query)) existing.queries.push(query);
        existing.bestRank = Math.min(existing.bestRank, rank);
        if (!existing.abstract && p.abstract) existing.abstract = p.abstract;
        return;
      }
      const entry = { ...p, queries: [query], bestRank: rank };
      byId.set(p.id, entry);
      byTitle.set(tkey, entry);
    });
  }
  const all = [...byId.values()];
  for (const p of all) {
    const qWords = new Set(p.queries.flatMap((q) => [...words(q)]));
    const text = words(`${p.title} ${p.abstract || ""}`);
    const overlap = qWords.size ? [...qWords].filter((w) => text.has(w)).length / qWords.size : 0;
    const age = p.year ? Math.max(0, now - p.year) : 8;
    p.score = Math.round((
      p.queries.length * 2.2 +
      (p.sourceLabels ? Math.min(p.sourceLabels.length, 3) * 0.6 : 0) +
      overlap * 4 +
      Math.max(0, 3 - age * 0.35) +
      Math.min(2, Math.log10((p.citations || 0) + 1)) +
      (p.abstract ? 1.5 : -2) -
      p.bestRank * 0.15
    ) * 100) / 100;
  }
  return all.sort((a, b) => b.score - a.score);
}

// ---------- Ethics ----------

// Signs that a project involves people in ways an Institutional Review Board needs to approve
const HUMAN_SUBJECTS = /\b(interview|survey|questionnaire|focus group|participant|user (study|test|testing)|usability (study|test)|field (trial|study|test)|pilot (study|with|in)|classroom (trial|study|deployment)|children|child|pupils?|students?'? (data|records|grades|marks)|minors?|parents?|patients?|clinic|recordings? of|record(ing)? (children|pupils|students|voices|speech)|consent|personal data|biometric|health (data|records)|interviewing|observ(e|ation) (lessons|classes|participants))\b/i;
// Inferring sensitive traits about individuals (allowed only when the point is auditing bias)
const SENSITIVE_INFERENCE = /\b(infer\w*|predict\w*|detect\w*|classif\w*|identif\w*|determin\w*)\b[^.]{0,70}\b(gender|sex|ethnicity|race|religion|sexual\w*|tribe)\b/i;
const BIAS_AUDIT = /\b(bias|fairness|audit\w*|disparit\w*|equit\w*)\b/i;

export function assessEthics(idea, stated) {
  const text = [idea.title, idea.one_liner, idea.problem, idea.approach, ...(idea.steps || []), JSON.stringify(idea.track_details || {})].join(" ");
  const review = ["none", "minimal", "irb"].includes(stated && stated.review) ? stated.review : null;
  const considerations = list(stated && stated.considerations, 6, 300);
  const why = str(stated && stated.why, 300);
  if (HUMAN_SUBJECTS.test(text) && review !== "irb") {
    return {
      review: "irb",
      why: why && review === "irb" ? why : "It involves people (participants, children, recordings or personal data), so an ethics board must approve it before any data is collected.",
      considerations: considerations.length ? considerations : [
        "Informed consent from every participant (for minors: parental consent and the child's own assent)",
        "Anonymise data, store it securely and say when it will be deleted",
        "Permission from the school, clinic or community where the work happens",
        "Minimise risks and burden for participants, and let them withdraw at any time",
      ],
      flagged: true,
    };
  }
  return { review: review || "none", why, considerations };
}

export const unethicalCore = (idea) => {
  const text = `${idea.title} ${idea.one_liner} ${idea.approach || ""}`;
  return SENSITIVE_INFERENCE.test(text) && !BIAS_AUDIT.test(text);
};

// ---------- Ideas ----------

const IDEA_TEXT = ["title", "one_liner", "problem", "gap", "approach", "novelty", "fit"];

// Keep only ideas that are complete and grounded: every cited paper must be one the agent actually found,
// and every idea must cite at least one. Tracks are normalised, near-duplicate titles removed.
export function validateIdeas(raw, { paperIds, datasetIds = new Set(), repoIds = new Set(), tracks = TRACK_IDS, existingTitles = [] }) {
  const seen = new Set(existingTitles.map(norm));
  const ideas = [];
  for (const idea of Array.isArray(raw) ? raw : []) {
    if (!idea || typeof idea !== "object") continue;
    const track = str(idea.track).toLowerCase();
    const trackId = TRACK_IDS.find((t) => track.startsWith(t.slice(0, 5)));
    if (!trackId || !tracks.includes(trackId)) continue;
    const out = { track: trackId };
    for (const k of IDEA_TEXT) out[k] = str(idea[k], k === "title" ? 140 : 900);
    if (!out.title || !out.one_liner || !out.gap) continue;
    const key = norm(out.title);
    if (seen.has(key)) continue;
    out.evidence = (Array.isArray(idea.evidence) ? idea.evidence : [])
      .map((e) => ({ paper: str(e && (e.paper || e.id), 120), how: str(e && (e.how || e.supports || e.why), 400) }))
      .filter((e) => paperIds.has(e.paper))
      .filter((e, i, a) => a.findIndex((x) => x.paper === e.paper) === i)
      .slice(0, 6);
    if (!out.evidence.length) continue;
    out.datasets = (Array.isArray(idea.datasets) ? idea.datasets : [])
      .map((d) => ({ id: str(d && (d.id || d.dataset), 200), why: str(d && (d.why || d.how), 300) }))
      .filter((d) => datasetIds.has(d.id))
      .slice(0, 4);
    // Projects already on GitHub the idea builds on, resembles or reuses (only ones the research found)
    out.prior_work = (Array.isArray(idea.prior_work) ? idea.prior_work : [])
      .map((w) => ({ repo: str(w && (w.repo || w.id), 20), relation: ["builds_on", "similar", "reuse"].includes(w && w.relation) ? w.relation : "similar", how: str(w && (w.how || w.why), 300) }))
      .filter((w) => repoIds.has(w.repo))
      .filter((w, i, a) => a.findIndex((x) => x.repo === w.repo) === i)
      .slice(0, 4);
    out.github_query = str(idea.github_query, 80);
    out.steps = list(idea.steps || idea.first_steps, 6, 300);
    out.deliverables = list(idea.deliverables, 6, 200);
    out.skills = list(idea.skills || idea.skills_needed, 8, 80);
    out.risks = list(idea.risks, 5, 250);
    out.questions = list(idea.questions || idea.questions_to_consider, 3, 300);
    out.track_details = {};
    const td = idea.track_details && typeof idea.track_details === "object" ? idea.track_details : {};
    for (const k of ["research_questions", "hypotheses", "method", "contribution", "users", "features", "evaluation", "customer", "value_proposition", "business_model", "validation", "market"]) {
      if (Array.isArray(td[k])) out.track_details[k] = list(td[k], 5, 300);
      else if (str(td[k])) out.track_details[k] = str(td[k], 600);
    }
    const f = Number(idea.feasibility);
    out.feasibility = Number.isFinite(f) ? Math.min(5, Math.max(1, Math.round(f))) : 3;
    const n = Number(idea.novelty_score);
    out.novelty_score = Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : 3;
    out.timeline = str(idea.timeline, 300);
    if (unethicalCore(out)) continue;
    out.ethics = assessEthics(out, idea.ethics);
    seen.add(key);
    ideas.push(out);
  }
  return ideas;
}

// How many ideas of each selected track make up a set of `total`
export function trackQuota(tracks, total = 10) {
  const list = tracks && tracks.length ? tracks : TRACK_IDS;
  const base = Math.floor(total / list.length);
  let extra = total - base * list.length;
  const out = {};
  for (const t of list) out[t] = base + (extra-- > 0 ? 1 : 0);
  return out;
}

// A short reference in a consistent style for documents and prompts
export function citation(p) {
  const authors = (p.authors || []).map((a) => (typeof a === "string" ? a : a.name || "")).filter(Boolean);
  const who = authors.length > 2 ? `${authors[0]} et al.` : authors.join(" & ") || "Unknown author";
  const where = p.venue ? ` ${p.venue}.` : "";
  const link = p.doi ? ` https://doi.org/${p.doi}` : p.url ? ` ${p.url}` : "";
  return `${who} (${p.year || "n.d."}). ${p.title}.${where}${link}`;
}
