import { test } from "node:test";
import assert from "node:assert/strict";
import { ASHESI_TEMPLATE, PROPOSAL_TEMPLATE } from "../editor/templates.js";

const text = (doc) => JSON.stringify(doc);
const seed = {
  title: "Offline Twi reading tutor", track: "thesis", year: 2027, degree: "B.Sc. Computer Science", department: "Department of Computer Science & Information Systems", award: "Bachelor of Science degree in Computer Science",
  keywords: ["AI", "literacy"], deliverables: ["App"], research_questions: ["RQ1?"],
  chapter1: { background: "Para one [1].\n\nPara two.", problem_statement: "Problem.", proposed_solution: "Solution.", aim: "Aim.", objectives: ["Build X", "Test Y"], significance: "Sig.", scope: "Scope.", literature: "Lit [1]." },
  references: ["Ama Mensah et al. (2023). Twi ASR corpus."],
};

test("the Ashesi template puts the owner's name, the title and the project type on the cover", () => {
  const doc = ASHESI_TEMPLATE("Kofi Boateng", seed);
  const t = text(doc);
  assert.match(t, /OFFLINE TWI READING TUTOR/);
  assert.match(t, /Kofi Boateng/);
  assert.match(t, /"THESIS"/);
  assert.match(t, /Thesis submitted to the Department of Computer Science & Information Systems, Ashesi University, in partial fulfilment of the requirements for the award of Bachelor of Science degree in Computer Science\./);
  assert.match(t, /Candidate’s Name: Kofi Boateng/);
  assert.match(t, /2027/);
  assert.match(t, /AI, literacy/);
  assert.doesNotMatch(t, /Andrew/);
});

test("the Ashesi template fills Chapter 1 and the references from the seed, with the integrity note", () => {
  const t = text(ASHESI_TEMPLATE("Kofi Boateng", seed));
  for (const s of ["Para one [1].", "Para two.", "Problem.", "Solution.", "Build X", "Lit [1].", "[1] Ama Mensah et al. (2023). Twi ASR corpus.", "rewrite it in your own words"]) assert.ok(t.includes(s), s);
});

test("without a seed the Ashesi template keeps its writing prompts", () => {
  const t = text(ASHESI_TEMPLATE("Ama Mensah"));
  assert.match(t, /PROJECT TITLE IN CAPITAL LETTERS/);
  assert.match(t, /APPLIED PROJECT/);
  assert.match(t, /Context the reader needs/);
  assert.doesNotMatch(t, /rewrite it in your own words/);
});

test("the general proposal adapts its design chapter to the track", () => {
  assert.match(text(PROPOSAL_TEMPLATE("A", { ...seed, track: "thesis" })), /Research Design.*RQ1\?/);
  assert.match(text(PROPOSAL_TEMPLATE("A", { ...seed, track: "entrepreneurship" })), /Business Model/);
  assert.match(text(PROPOSAL_TEMPLATE("A", { ...seed, track: "applied" })), /Functional Requirements/);
  assert.match(text(PROPOSAL_TEMPLATE("A")), /Capstone Project/);
});
