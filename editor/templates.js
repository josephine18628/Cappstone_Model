// Ashesi University applied-project report, following the layout of the Chapters 1-2 draft:
// two title pages, front matter with roman page numbers, auto-numbered chapters, generated contents lists.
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

export function ASHESI_TEMPLATE(name = "Your Full Name") {
  const year = String(new Date().getFullYear());
  const title = "PROJECT TITLE IN CAPITAL LETTERS: A SHORT, SPECIFIC DESCRIPTION OF WHAT YOU BUILT OR STUDIED";
  return {
    type: "doc",
    content: [
      // Title page 1
      { type: "image", attrs: { src: "/assets/images/docs/ashesi-logo.png", alt: "Ashesi University logo", title: "Ashesi University" } },
      center("ASHESI UNIVERSITY", ["bold"]),
      blank(), blank(),
      center(title, ["bold"]),
      blank(), blank(),
      center("APPLIED PROJECT", ["bold"]),
      center("B.Sc. Computer Science"),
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
      center("APPLIED PROJECT", ["bold"]),
      center("Applied Project submitted to the Department of Computer Science & Information Systems, Ashesi University, in partial fulfilment of the requirements for the award of Bachelor of Science degree in Computer Science."),
      blank(), blank(),
      center(name),
      center(year),
      blank(), blank(),
      center("Draft: Chapter 1 (Introduction and Literature Review) and Chapter 2 (Requirements Analysis Plan)", ["italic"]),
      pageBreak(),

      // Front matter (roman page numbers in the PDF)
      front("DECLARATION"),
      p("I hereby declare that this Applied Project is the result of my own original work and that no part of it has been presented for another degree in this university or elsewhere.", { textAlign: "justify" }),
      p("Candidate’s Signature: ......................................................................"),
      p(`Candidate’s Name: ${name}`),
      p("Date: ......................................................................................"),
      p("I hereby declare that preparation and presentation of this Applied Project was supervised in accordance with the guidelines on supervision of Applied Project laid down by Ashesi University.", { textAlign: "justify" }),
      p("Supervisor’s Signature: ...................................................................."),
      p("Supervisor’s Name: ........................................................................."),
      p("Date: ......................................................................................"),
      pageBreak(),

      front("Abstract"),
      hint("Summarise the problem, what you built or studied, how you did it, and what you found, in about 150–250 words. Write this last."),
      pageBreak(),

      front("Keywords"),
      { type: "paragraph", attrs: { textAlign: "justify" }, content: [...t("Keywords:", ["bold"]), ...t(" keyword one, keyword two, keyword three, keyword four.")] },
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
      h(1, "Introduction"),
      hint("Open with two or three sentences on the problem and why it matters. Chapter and section numbers are added automatically."),
      h(2, "Background"),
      hint("Context the reader needs: the domain, the current situation, and key facts with citations [1]."),
      h(2, "Problem Definition and Context"),
      h(3, "Problem Statement and Proposed Solution"),
      hint("State the specific problem in one paragraph, then the solution you propose."),
      h(2, "Aim, Objectives, and Significance"),
      h(3, "Aim"),
      hint("One sentence: what the project sets out to achieve."),
      h(3, "Specific Objectives"),
      { type: "bulletList", content: ["O1: …", "O2: …", "O3: …"].map((o) => ({ type: "listItem", content: [p(o)] })) },
      h(3, "Significance"),
      hint("Who benefits and how."),
      h(2, "Review of Literature and Related Works"),
      hint("Group the literature by theme, compare related systems, and end with the research gap."),
      caption("figure", "Conceptual framework: literature strands and the system layers they inform."),
      h(2, "Scope and Limitations"),
      h(2, "Contributions and End Product"),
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
      pageBreak(),

      front("References"),
      hint("[1] Author, A. (Year). Title of the work. Publisher or Journal, volume(issue), pages. https://doi.org/…"),
      pageBreak(),

      front("Appendices"),
      h(2, "Appendix A: Draft Elicitation Instruments", { numbered: false }),
      hint("Interview guides, questionnaires, observation checklists."),
    ],
  };
}
