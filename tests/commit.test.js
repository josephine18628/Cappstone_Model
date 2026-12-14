import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1, seedUser } from "./helpers/d1.js";
import { fakeAi } from "./helpers/fake-ai.js";
import { commitIdea, ashesiDegree, fallbackDraft } from "../lib/ideas/commit.js";
import { saveIdeas, loadChat, addMessage, listMessages, listIdeas, saveChat, historyForModel } from "../lib/ideas/store.js";

function setup() {
  const DB = createD1();
  const user = seedUser(DB);
  const now = Date.now();
  const corpus = {
    papers: {
      P1: { label: "P1", id: "doi:10.1/a", title: "Twi ASR corpus", year: 2023, authors: ["Ama Mensah", "Kofi Boateng", "Esi Owusu"], venue: "Interspeech", doi: "10.1/a", abstract: "Corpus" },
      P2: { label: "P2", id: "arxiv:2401.00001", title: "LLM tutors in Africa", year: 2024, authors: ["B"], arxivId: "2401.00001", abstract: "Tutors" },
    },
    datasets: { D1: { label: "D1", id: "zenodo:123", title: "Twi speech", source: "Zenodo", kind: "dataset" } },
    gaps: [], queries: [], stats: { searches: 9, found: 120, read: 12, fullText: 5 },
  };
  DB.raw.prepare("INSERT INTO idea_chats (id, user_id, mode, tracks, title, status, brief, coverage, corpus, created_at, updated_at) VALUES ('c1', ?, 'find', '[\"applied\"]', 'Chat', 'ideas', ?, '{}', ?, ?, ?)")
    .run(user.id, JSON.stringify({ interests: ["AI", "Education"], constraints: { timeline_months: 6 } }), JSON.stringify(corpus), now, now);
  return { DB, user };
}

const idea = {
  title: "Offline Twi reading tutor", track: "applied", one_liner: "A phone tutor that teaches Twi reading offline.", problem: "Pupils struggle.", gap: "No offline Twi tutors.", approach: "Build it.",
  evidence: [{ paper: "P1", label: "P1", id: "doi:10.1/a", title: "Twi ASR corpus", year: 2023, how: "Provides speech data" }, { paper: "P2", label: "P2", id: "arxiv:2401.00001", title: "LLM tutors in Africa", year: 2024, how: "Shows tutors need offline" }],
  datasets: [{ id: "zenodo:123", label: "D1", why: "speech" }], steps: ["Interview teachers"], deliverables: ["Android app"], skills: ["Kotlin"], feasibility: 4, novelty_score: 4,
};

test("commitIdea creates the project, seeded document, evidence collection and milestones", async () => {
  const { DB, user } = setup();
  const env = { DB };
  const chat = await loadChat(env, "c1", user.id);
  const { ids } = await saveIdeas(env, chat, [idea]);
  const stored = (await listIdeas(env, "c1"))[0];
  assert.equal(stored.id, ids[0]);
  const ai = fakeAi({ draft: (o) => {
    assert.match(o.messages[1].content, /\[1\] Twi ASR corpus/);
    return { background: "Reading in Twi matters a great deal for early literacy in Ghana [1].\n\nSecond paragraph.", problem_statement: "P", proposed_solution: "S", aim: "A", objectives: ["O1", "O2"], significance: "Sig", scope: "Scope", literature: "Lit [1] [2]" };
  } });
  const profile = { name: user.name, school: { name: "Ashesi University" }, programme: "B.Sc. Computer Science", graduationYear: 2027, stage: "proposal" };
  const out = await commitIdea(env, ai, { user, chat, idea: stored, profile });

  const project = await DB.prepare("SELECT * FROM projects WHERE id = ?").bind(out.projectId).first();
  assert.equal(project.title, "Offline Twi reading tutor");
  assert.equal(project.track, "applied");
  assert.equal(project.stage, "proposal");
  assert.equal(JSON.parse(project.idea).chatId, "c1");

  const doc = await DB.prepare("SELECT * FROM documents WHERE id = ?").bind(out.documentId).first();
  assert.equal(doc.template, "ashesi");
  assert.equal(doc.project_id, out.projectId);
  const seed = JSON.parse(doc.seed);
  assert.equal(seed.title, "Offline Twi reading tutor");
  assert.equal(seed.year, 2027);
  assert.equal(seed.department, "Department of Computer Science & Information Systems");
  assert.deepEqual(seed.chapter1.objectives, ["O1", "O2"]);
  assert.equal(seed.references[0], "Ama Mensah et al. (2023). Twi ASR corpus. Interspeech. https://doi.org/10.1/a");
  assert.equal(seed.references.length, 2);

  const collection = await DB.prepare("SELECT * FROM collections WHERE id = ?").bind(out.collectionId).first();
  assert.equal(collection.project_id, out.projectId);
  const items = (await DB.prepare("SELECT paper_id FROM collection_papers WHERE collection_id = ?").bind(out.collectionId).all()).results.map((r) => r.paper_id);
  assert.deepEqual(items.sort(), ["arxiv:2401.00001", "doi:10.1/a", "zenodo:123"]);
  const snapshot = JSON.parse((await DB.prepare("SELECT data FROM papers WHERE id = 'zenodo:123'").first()).data);
  assert.equal(snapshot.kind, "dataset");

  const milestones = (await DB.prepare("SELECT title, due_date FROM milestones WHERE project_id = ? ORDER BY due_date").bind(out.projectId).all()).results;
  assert.equal(milestones.length, 8);
  const lastDue = new Date(milestones[7].due_date);
  const months = (lastDue - new Date()) / (30.4 * 86400000);
  assert.ok(months > 5.5 && months < 6.5, "spread over the student's 6-month timeline");

  assert.equal((await listIdeas(env, "c1"))[0].status, "chosen");
  const after = await loadChat(env, "c1", user.id);
  assert.equal(after.status, "committed");
  assert.equal(after.projectId, out.projectId);
});

test("non-Ashesi students get the general proposal template, and drafting failures fall back", async () => {
  const { DB, user } = setup();
  const env = { DB };
  const chat = await loadChat(env, "c1", user.id);
  await saveIdeas(env, chat, [idea]);
  const stored = (await listIdeas(env, "c1"))[0];
  const ai = fakeAi({ draft: () => new Error("down") });
  const out = await commitIdea(env, ai, { user, chat, idea: stored, profile: { name: user.name, school: { name: "University of Ghana" }, programme: "Computer Science" } });
  const doc = await DB.prepare("SELECT template, seed FROM documents WHERE id = ?").bind(out.documentId).first();
  assert.equal(doc.template, "proposal");
  const seed = JSON.parse(doc.seed);
  assert.equal(seed.school, "University of Ghana");
  assert.equal(seed.chapter1.problem_statement, "No offline Twi tutors.");
});

test("store: messages, ideas batches and model history", async () => {
  const { DB, user } = setup();
  const env = { DB };
  await addMessage(env, "c1", "user", "Hello", null);
  await addMessage(env, "c1", "research", "Searched 9 angles", { stats: {} });
  await addMessage(env, "c1", "assistant", "Hi!", { quickReplies: ["a"] });
  const messages = await listMessages(env, "c1");
  assert.deepEqual(messages.map((m) => m.role), ["user", "research", "assistant"]);
  assert.deepEqual(messages[2].data, { quickReplies: ["a"] });
  assert.deepEqual(historyForModel(messages).map((m) => m.role), ["user", "assistant", "assistant"]);
  assert.match(historyForModel(messages)[1].content, /Research finished/);
  const chat = await loadChat(env, "c1", user.id);
  const first = await saveIdeas(env, chat, [idea]);
  const second = await saveIdeas(env, chat, [{ ...idea, title: "Second" }]);
  assert.equal(first.batch, 1);
  assert.equal(second.batch, 2);
  assert.equal((await listIdeas(env, "c1"))[0].title, "Second", "newest batch first");
  await saveChat(env, "c1", { status: "interview", brief: { interests: ["X"] } });
  assert.deepEqual((await loadChat(env, "c1", user.id)).brief, { interests: ["X"] });
  assert.equal(await loadChat(env, "c1", "someone-else"), null, "chats are private to their owner");
});

test("ashesiDegree maps programmes to Ashesi's department and award wording", () => {
  assert.deepEqual(ashesiDegree("B.Sc. Computer Science"), { degree: "B.Sc. Computer Science", department: "Department of Computer Science & Information Systems", award: "Bachelor of Science degree in Computer Science" });
  assert.equal(ashesiDegree("Mechanical Engineering").department, "Department of Engineering");
  assert.equal(ashesiDegree("Mechanical Engineering").degree, "B.Sc. Mechanical Engineering");
  assert.equal(ashesiDegree("Business Administration").department, "Department of Business Administration");
  assert.equal(ashesiDegree("").degree, "B.Sc. Computer Science");
});

test("fallbackDraft builds Chapter 1 from the idea itself", () => {
  const d = fallbackDraft(idea);
  assert.equal(d.problem_statement, idea.gap);
  assert.match(d.literature, /Twi ASR corpus \[1\]/);
});
