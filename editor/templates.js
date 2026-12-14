// Document templates, filled in on a document's first open.
// - ashesi: Ashesi University applied-project / thesis report, following the layout of the Chapters 1-2 draft
//   (two title pages, roman-numbered front matter, auto-numbered chapters, generated contents lists).
// - proposal: a general capstone proposal for any school.
// Both accept a `seed` (from the Idea Coach): the project title, type, degree, a drafted Chapter 1 and references.
const t = (text, marks) => (text ? [{ type: "text", text, ...(marks ? { marks: marks.map((m) => ({ type: m })) } : {}) }] : []);
const p = (text, attrs = {}) => ({ type: "paragraph", attrs, content: t(text) });
const center = (text, marks, kind = "cover") => ({ type: "paragraph", attrs: { textAlign: "center", kind }, content: t(text, marks) });
const blank = () => ({ type: "paragraph", attrs: { kind: "cover" } });
const h = (level, text, opts = {}) => ({ type: "heading", attrs: { level, numbered: opts.numbered !== false, textAlign: opts.center ? "center" : null }, content: t(text) });
const front = (text) => h(1, text, { numbered: false, center: true });
const pageBreak = () => ({ type: "pageBreak" });
const list = (kind) => ({ type: "tocBlock", attrs: { kind } });
const hint = (text) => ({ type: "paragraph", content: t(text, ["italic"]) });
const caption = (kind, text) => ({ type: "paragraph", attrs: { kind, textAlign: "center" }, content: t(text) });
const justified = (text) => p(text, { textAlign: "justify" });
const bullets = (items) => ({ type: "bulletList", content: items.map((i) => ({ type: "listItem", content: [p(i)] })) });

// Drafted prose if the seed has it, otherwise the writing prompt
const prose = (text, fallback) => (text ? String(text).split(/\n{2,}/).map((para) => justified(para.trim())).filter((n) => n.content.length) : [hint(fallback)]);

const DRAFT_NOTE = "Drafted by Kowari from your chosen idea and the papers behind it. Check every claim against the sources and rewrite it in your own words before submitting.";

function abbreviations() {
  const row = (term, meaning, header) => ({
    type: "tableRow",
    content: [
      { type: header ? "tableHeader" : "tableCell", content: [{ type: "paragraph", content: t(term, header ? null : ["bold"]) }] },
      { type: header ? "tableHeader" : "tableCell", content: [{ type: "paragraph", content: t(meaning) }] },
    ],
  });
  return { type: "table", content: [row("Abbreviation", "Meaning", true), row("AI", "Artificial Intelligence"), row("API", "Application Programming Interface"), row("UI", "User Interface")] };
}

const PROJECT_TYPES = { applied: "Applied Project", entrepreneurship: "Entrepreneurship Project", thesis: "Thesis" };

function chapterOne(seed) {
  const c = (seed && seed.chapter1) || {};
  const objectives = Array.isArray(c.objectives) && c.objectives.length ? c.objectives : ["O1: …", "O2: …", "O3: …"];
  return [
    h(1, "Introduction"),
    ...(seed && seed.chapter1 ? [hint(DRAFT_NOTE)] : [hint("Open with two or three sentences on the problem and why it matters. Chapter and section numbers are added automatically.")]),
    h(2, "Background"),
    ...prose(c.background, "Context the reader needs: the domain, the current situation, and key facts with citations [1]."),
    h(2, "Problem Definition and Context"),
    h(3, "Problem Statement and Proposed Solution"),
    ...prose([c.problem_statement, c.proposed_solution].filter(Boolean).join("\n\n"), "State the specific problem in one paragraph, then the solution you propose."),
    h(2, "Aim, Objectives, and Significance"),
    h(3, "Aim"),
    ...prose(c.aim, "One sentence: what the project sets out to achieve."),
    h(3, "Specific Objectives"),
    bullets(objectives),
    h(3, "Significance"),
    ...prose(c.significance, "Who benefits and how."),
    h(2, "Review of Literature and Related Works"),
    ...prose(c.literature, "Group the literature by theme, compare related systems, and end with the research gap."),
    caption("figure", "Conceptual framework: literature strands and the system layers they inform."),
    h(2, "Scope and Limitations"),
    ...prose(c.scope, "What the project covers and what it deliberately leaves out."),
    h(2, "Contributions and End Product"),
    ...(seed && seed.deliverables && seed.deliverables.length ? [bullets(seed.deliverables)] : [hint("What you will hand in: the system, the study, the venture, and the report.")]),
  ];
}

// The Ethics section: what the ethics board (IRB) will look at, from the idea's assessment
function ethicsSection(seed) {
  const e = seed && seed.ethics;
  if (!e) return [hint("Who could be affected, what approval you need, and how you will protect participants and their data.")];
  const intro = e.review === "irb"
    ? `This project involves people, so it requires approval from the Institutional Review Board (IRB) before any data is collected. ${e.why || ""}`.trim()
    : e.why || "This project does not involve human participants or personal data; it will still follow the university's research ethics guidelines.";
  return [justified(intro), ...(e.considerations && e.considerations.length ? [bullets(e.considerations)] : [])];
}

function references(seed) {
  const refs = seed && Array.isArray(seed.references) && seed.references.length ? seed.references : null;
  return refs ? refs.map((r, i) => p(`[${i + 1}] ${r}`)) : [hint("[1] Author, A. (Year). Title of the work. Publisher or Journal, volume(issue), pages. https://doi.org/…")];
}

export function ASHESI_TEMPLATE(name = "Your Full Name", seed = null) {
  const year = String((seed && seed.year) || new Date().getFullYear());
  const title = (seed && seed.title ? seed.title : "PROJECT TITLE IN CAPITAL LETTERS: A SHORT, SPECIFIC DESCRIPTION OF WHAT YOU BUILT OR STUDIED").toUpperCase();
  const type = (seed && PROJECT_TYPES[seed.track]) || "Applied Project";
  const degree = (seed && seed.degree) || "B.Sc. Computer Science";
  const department = (seed && seed.department) || "Department of Computer Science & Information Systems";
  const award = (seed && seed.award) || "Bachelor of Science degree in Computer Science";
  return {
    type: "doc",
    content: [
      // Title page 1
      { type: "image", attrs: { src: "/assets/images/docs/ashesi-logo.png", alt: "Ashesi University logo", title: "Ashesi University" } },
      center("ASHESI UNIVERSITY", ["bold"]),
      blank(), blank(),
      center(title, ["bold"]),
      blank(), blank(),
      center(type.toUpperCase(), ["bold"]),
      center(degree),
      blank(), blank(), blank(),
      center(name),
      center(year),
      pageBreak(),

      // Title page 2
      blank(),
      center("ASHESI UNIVERSITY", ["bold"]),
      blank(), blank(),
      center(title, ["bold"]),
      blank(), blank(),
      center(type.toUpperCase(), ["bold"]),
      center(`${type} submitted to the ${department}, Ashesi University, in partial fulfilment of the requirements for the award of ${award}.`),
      blank(), blank(),
      center(name),
      center(year),
      blank(), blank(),
      center("Draft: Chapter 1 (Introduction and Literature Review) and Chapter 2 (Requirements Analysis Plan)", ["italic"]),
      pageBreak(),

      // Front matter (roman page numbers in the PDF)
      front("DECLARATION"),
      p(`I hereby declare that this ${type} is the result of my own original work and that no part of it has been presented for another degree in this university or elsewhere.`, { textAlign: "justify" }),
      p("Candidate’s Signature: ......................................................................"),
      p(`Candidate’s Name: ${name}`),
      p("Date: ......................................................................................"),
      p(`I hereby declare that preparation and presentation of this ${type} was supervised in accordance with the guidelines on supervision of ${type} laid down by Ashesi University.`, { textAlign: "justify" }),
      p("Supervisor’s Signature: ...................................................................."),
      p("Supervisor’s Name: ........................................................................."),
      p("Date: ......................................................................................"),
      pageBreak(),

      front("Abstract"),
      hint("Summarise the problem, what you built or studied, how you did it, and what you found, in about 150–250 words. Write this last."),
      pageBreak(),

      front("Keywords"),
      { type: "paragraph", attrs: { textAlign: "justify" }, content: [...t("Keywords:", ["bold"]), ...t(` ${seed && seed.keywords && seed.keywords.length ? seed.keywords.join(", ") : "keyword one, keyword two, keyword three, keyword four"}.`)] },
      pageBreak(),

      front("Table of Contents"),
      list("contents"),
      pageBreak(),

      front("List of Figures"),
      list("figures"),
      pageBreak(),

      front("List of Tables"),
      list("tables"),
      pageBreak(),

      front("List of Abbreviations and Technical Terms"),
      abbreviations(),
      pageBreak(),

      // Chapter 1 (arabic page numbers start here)
      ...chapterOne(seed),
      pageBreak(),

      // Chapter 2
      h(1, "Requirements"),
      hint("Explain how requirements will be gathered, analysed and validated."),
      h(2, "Requirements Elicitation Plan"),
      caption("table", "Requirements elicitation plan."),
      h(2, "Key Stakeholders"),
      h(2, "Use Case Analysis"),
      h(2, "System Requirements"),
      h(3, "Functional Requirements"),
      h(3, "Non-Functional Requirements"),
      h(2, "Proposed System"),
      h(2, "Ethics"),
      ...ethicsSection(seed),
      pageBreak(),

      front("References"),
      ...references(seed),
      pageBreak(),

      front("Appendices"),
      h(2, "Appendix A: Draft Elicitation Instruments", { numbered: false }),
      hint("Interview guides, questionnaires, observation checklists."),
    ],
  };
}

// A general capstone proposal for students at any school
export function PROPOSAL_TEMPLATE(name = "Your Full Name", seed = null) {
  const year = String((seed && seed.year) || new Date().getFullYear());
  const title = seed && seed.title ? seed.title : "Project Title: A Short, Specific Description";
  const type = (seed && PROJECT_TYPES[seed.track]) || "Capstone Project";
  const track = seed && seed.track;
  const methodChapter = track === "thesis"
    ? [h(1, "Research Design"), h(2, "Research Questions and Hypotheses"), ...(seed && seed.research_questions ? [bullets(seed.research_questions)] : [hint("List your research questions and testable hypotheses.")]), h(2, "Method"), hint("Study design, participants or data, procedure, analysis."), h(2, "Ethics"), ...ethicsSection(seed)]
    : track === "entrepreneurship"
      ? [h(1, "Venture Design"), h(2, "Customer and Problem"), h(2, "Value Proposition"), h(2, "Business Model"), h(2, "Validation Plan"), hint("The experiments that will prove demand: interviews, pilots, pre-sales."), h(2, "Ethics"), ...ethicsSection(seed)]
      : [h(1, "Requirements and Design"), h(2, "Stakeholders and Users"), h(2, "Functional Requirements"), h(2, "Non-Functional Requirements"), h(2, "System Design"), h(2, "Evaluation Plan"), h(2, "Ethics"), ...ethicsSection(seed)];
  return {
    type: "doc",
    content: [
      blank(), blank(), blank(),
      center(title, ["bold"]),
      blank(),
      center(type),
      center((seed && seed.degree) || "Degree programme"),
      center((seed && seed.school) || "University"),
      blank(), blank(),
      center(name),
      center(year),
      pageBreak(),
      front("Abstract"),
      hint("Summarise the problem, approach and expected contribution in about 200 words. Write this last."),
      pageBreak(),
      front("Table of Contents"),
      list("contents"),
      pageBreak(),
      ...chapterOne(seed),
      pageBreak(),
      ...methodChapter,
      pageBreak(),
      h(1, "Work Plan"),
      hint("Milestones and timeline; your Kowari project has a milestone plan you can copy from."),
      pageBreak(),
      front("References"),
      ...references(seed),
    ],
  };
}

export const TEMPLATES = { ashesi: ASHESI_TEMPLATE, proposal: PROPOSAL_TEMPLATE };
