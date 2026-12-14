import { test } from "node:test";
import assert from "node:assert/strict";
import { assessEthics, unethicalCore, validateIdeas } from "../lib/ideas/brief.js";
import { milestonePlan } from "../lib/ideas/commit.js";
import { TEMPLATE } from "../lib/milestones.js";
import { ASHESI_TEMPLATE, PROPOSAL_TEMPLATE } from "../editor/templates.js";

const base = { title: "Offline reading tutor", one_liner: "A tutor app.", problem: "", approach: "", steps: [] };

test("assessEthics keeps the writer's IRB assessment", () => {
  const e = assessEthics({ ...base, approach: "Run a pilot with 30 children" }, { review: "irb", why: "Children take part.", considerations: ["Parental consent and child assent"] });
  assert.deepEqual(e, { review: "irb", why: "Children take part.", considerations: ["Parental consent and child assent"] });
});

test("assessEthics upgrades to IRB when people are involved but the writer said none", () => {
  for (const approach of ["Interview 12 teachers about workload", "Record children reading aloud", "Run a usability test with parents", "Collect students' records from the school"]) {
    const e = assessEthics({ ...base, approach }, { review: "none" });
    assert.equal(e.review, "irb", approach);
    assert.equal(e.flagged, true);
    assert.ok(e.considerations.some((c) => /assent/.test(c)));
  }
});

test("assessEthics leaves purely technical work alone", () => {
  const e = assessEthics({ ...base, approach: "Benchmark three ASR models on a public corpus" }, { review: "minimal", why: "Public data only." });
  assert.equal(e.review, "minimal");
  assert.equal(assessEthics(base, undefined).review, "none");
});

test("ideas built on inferring sensitive traits are dropped, bias audits are kept", () => {
  assert.equal(unethicalCore({ title: "HandWrite Ghana: Inferring Gender and Grade from Children's Handwriting", one_liner: "x" }), true);
  assert.equal(unethicalCore({ title: "Predicting ethnicity from voice recordings", one_liner: "x" }), true);
  assert.equal(unethicalCore({ title: "Investigating Gender and Dialect Bias in ASR for Ghanaian Children", one_liner: "Audits whether models perform worse for girls" }), false);
  const kept = validateIdeas([
    { title: "Inferring gender from children's handwriting", track: "applied", one_liner: "x", gap: "y", evidence: [{ paper: "P1" }] },
    { title: "Auditing gender bias in reading-assessment ASR", track: "thesis", one_liner: "Checks fairness", gap: "y", evidence: [{ paper: "P1" }], ethics: { review: "minimal" } },
  ], { paperIds: new Set(["P1"]) });
  assert.deepEqual(kept.map((i) => i.title), ["Auditing gender bias in reading-assessment ASR"]);
  assert.equal(kept[0].ethics.review, "minimal");
});

test("projects that need IRB get an approval milestone before data collection", () => {
  assert.equal(milestonePlan({ ethics: { review: "none" } }), TEMPLATE);
  const plan = milestonePlan({ ethics: { review: "irb" } });
  assert.equal(plan.length, TEMPLATE.length + 1);
  const irb = plan.findIndex((m) => /IRB/.test(m.title));
  const build = plan.findIndex((m) => /Build \/ data collection/.test(m.title));
  assert.ok(irb > 0 && irb < build, "approval comes before data collection");
  assert.ok(plan.every((m, i) => i === 0 || m.share >= plan[i - 1].share), "still in date order");
});

test("the proposal's Ethics section explains the IRB requirement", () => {
  const seed = { title: "T", track: "applied", ethics: { review: "irb", why: "Children take part.", considerations: ["Parental consent and child assent"] } };
  for (const doc of [ASHESI_TEMPLATE("Ama", seed), PROPOSAL_TEMPLATE("Ama", seed)]) {
    const t = JSON.stringify(doc);
    assert.match(t, /requires approval from the Institutional Review Board \(IRB\) before any data is collected\. Children take part\./);
    assert.match(t, /Parental consent and child assent/);
  }
  assert.match(JSON.stringify(ASHESI_TEMPLATE("Ama")), /how you will protect participants/);
});
