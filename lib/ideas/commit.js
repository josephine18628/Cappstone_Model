// Turning a chosen idea into a project: the project itself, a proposal document pre-filled with the
// idea (Ashesi template for Ashesi students, the general proposal otherwise) and a drafted Chapter 1,
// a collection of the papers and datasets behind it, and a milestone plan across the student's timeline.
import { MODELS } from "../ai.js";
import { TEMPLATE as MILESTONES } from "../milestones.js";
import { draftSystem } from "./prompts.js";
import { citation, TRACKS } from "./brief.js";
import { humaniseIdea } from "./agent.js";

const PROJECT_TYPES = { applied: "Applied Project", entrepreneurship: "Entrepreneurship Project", thesis: "Thesis" };

// Ashesi's department and award wording, from the programme the student gave at onboarding
export function ashesiDegree(programme) {
  const p = String(programme || "");
  const degree = /B\.?\s?Sc|B\.?\s?A\b|Bachelor/i.test(p) ? p : p ? `B.Sc. ${p}` : "B.Sc. Computer Science";
  const field = degree.replace(/^(B\.?\s?Sc\.?|B\.?\s?A\.?|Bachelor of \w+( in)?)\s*/i, "").trim() || "Computer Science";
  let department = "Department of Computer Science & Information Systems";
  if (/engineer/i.test(field)) department = "Department of Engineering";
  else if (/business|economics|account|finance|marketing/i.test(field)) department = "Department of Business Administration";
  else if (/law|humanities|social|politic|international/i.test(field)) department = "Department of Humanities & Social Sciences";
  const award = /B\.?\s?A\b|Arts/i.test(degree) ? `Bachelor of Arts degree in ${field}` : `Bachelor of Science degree in ${field}`;
  return { degree, department, award };
}

// Deterministic Chapter 1 if the drafting model is unavailable
export function fallbackDraft(idea) {
  return {
    background: idea.problem || "",
    problem_statement: idea.gap || "",
    proposed_solution: idea.approach || "",
    aim: idea.one_liner || "",
    objectives: (idea.steps || []).slice(0, 5),
    significance: idea.fit || "",
    scope: "",
    literature: (idea.evidence || []).map((e, i) => `${e.title} [${i + 1}]: ${e.how}`).join("\n\n"),
  };
}

export async function draftChapterOne(env, ai, idea, meta) {
  const numbered = (idea.evidence || []).map((e, i) => `[${i + 1}] ${e.title} (${e.year || "n.d."}): ${e.how}`).join("\n");
  try {
    const out = await ai.chatJson(env, {
      model: MODELS.fast,
      fallbacks: [MODELS.deep],
      messages: [
        { role: "system", content: draftSystem({ track: idea.track }) },
        { role: "user", content: `Idea:\n${JSON.stringify({ title: idea.title, track: idea.track, one_liner: idea.one_liner, problem: idea.problem, gap: idea.gap, approach: idea.approach, novelty: idea.novelty, deliverables: idea.deliverables, track_details: idea.track_details })}\n\nEvidence (cite by number):\n${numbered}` },
      ],
      temperature: 0.5,
      maxTokens: 3000,
      validate: (v) => typeof v.background === "string" && v.background.length > 50,
      meta: { ...meta, purpose: "draft" },
    });
    const d = out.json;
    return { ...d, objectives: Array.isArray(d.objectives) ? d.objectives.map(String).slice(0, 6) : [] };
  } catch {
    return fallbackDraft(idea);
  }
}

function paperSnapshot(p) {
  const s = { id: p.id, title: p.title, authors: p.authors || [], year: p.year || null, venue: p.venue || "", doi: p.doi || "", url: p.url || "", abstract: p.abstract || "", citations: p.citations ?? null, sourceLabels: p.sourceLabels || [] };
  if (p.arxivId) s.arxivId = p.arxivId;
  return s;
}

const datasetSnapshot = (d) => ({ id: d.id, kind: "dataset", title: d.title, description: d.description || "", url: d.url || "", sourceLabel: d.source || "", year: d.year || null });

const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// The standard capstone path; projects with people involved get ethics approval early, before any data collection
export function milestonePlan(idea) {
  if (idea.ethics?.review !== "irb") return MILESTONES;
  const irb = { title: "Ethics (IRB) approval", share: 0.14, description: "Submit your protocol, consent and assent forms and data plan to the ethics board. No data collection with people until it's approved." };
  return [...MILESTONES.filter((m) => m.share < irb.share), irb, ...MILESTONES.filter((m) => m.share >= irb.share)];
}

export async function commitIdea(env, ai, { user, chat, idea, profile, meta = {} }) {
  const now = Date.now();
  const corpus = chat.corpus || { papers: {}, datasets: {} };
  const papersByLabel = corpus.papers || {};
  const evidence = (idea.evidence || []).map((e) => ({ ...e, paper: papersByLabel[e.label] || null }));
  const isAshesi = /ashesi/i.test(profile.school?.name || "");
  // Labels the agent uses internally (P4, D10) are turned into readable references throughout
  const draft = humaniseIdea(await draftChapterOne(env, ai, humaniseIdea(idea, corpus), meta), corpus);

  // 1. Project
  const projectId = crypto.randomUUID();
  const stage = profile.stage === "writing" ? "writing" : profile.stage === "building" ? "building" : "proposal";
  const description = `${idea.one_liner}\n\nGap: ${idea.gap}`.slice(0, 2000);
  const ideaRecord = { ...idea, chatId: chat.id, chosenAt: now };

  // 2. Proposal document, pre-filled on first open
  const documentId = crypto.randomUUID();
  const degree = isAshesi ? ashesiDegree(profile.programme) : { degree: profile.programme || "", department: "", award: "" };
  const seed = {
    title: idea.title,
    track: idea.track,
    year: profile.graduationYear || new Date().getFullYear(),
    school: profile.school?.name || "",
    ...degree,
    keywords: [...new Set([...(chat.brief.interests || []).slice(0, 3), ...(idea.skills || []).slice(0, 2)])].slice(0, 6),
    deliverables: idea.deliverables || [],
    research_questions: idea.track_details?.research_questions || null,
    chapter1: draft,
    ethics: idea.ethics || null,
    references: evidence.map((e) => citation(e.paper || e)),
  };
  const docTitle = `${PROJECT_TYPES[idea.track] || "Project"} proposal: ${idea.title}`.slice(0, 200);

  // 3. Collection of the evidence (and the datasets the idea uses)
  const collectionId = crypto.randomUUID();
  const items = [
    ...evidence.filter((e) => e.paper).map((e) => ({ id: e.paper.id, data: paperSnapshot(e.paper) })),
    ...(idea.datasets || []).map((d) => corpus.datasets?.[d.label]).filter(Boolean).map((d) => ({ id: d.id, data: datasetSnapshot(d) })),
  ].filter((x, i, a) => x.id && a.findIndex((y) => y.id === x.id) === i);

  // 4. Milestones across the student's timeline (8 months unless they said otherwise)
  const months = Number(chat.brief?.constraints?.timeline_months) || 8;
  const start = new Date(isoDate(now));
  const span = months * 30.4 * 86400000;

  const statements = [
    env.DB.prepare("INSERT INTO projects (id, owner_id, title, description, stage, track, idea, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(projectId, user.id, idea.title.slice(0, 140), description, stage, idea.track, JSON.stringify(ideaRecord), now, now),
    env.DB.prepare("INSERT INTO documents (id, owner_id, project_id, title, template, seed, created_at, updated_at, last_edited_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(documentId, user.id, projectId, docTitle, isAshesi ? "ashesi" : "proposal", JSON.stringify(seed), now, now, user.id),
    env.DB.prepare("INSERT INTO collections (id, user_id, name, description, project_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(collectionId, user.id, `Evidence: ${idea.title}`.slice(0, 80), `Papers and datasets behind “${idea.title}”, found by the Idea Coach.`.slice(0, 300), projectId, now),
    ...items.flatMap((item) => [
      env.DB.prepare("INSERT INTO papers (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING").bind(item.id, JSON.stringify(item.data), now),
      env.DB.prepare("INSERT OR IGNORE INTO collection_papers (collection_id, paper_id, added_at) VALUES (?, ?, ?)").bind(collectionId, item.id, now),
    ]),
    ...milestonePlan(idea).map((m) => env.DB.prepare("INSERT INTO milestones (id, project_id, title, description, due_date, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'todo', ?, ?, ?)")
      .bind(crypto.randomUUID(), projectId, m.title, m.description, isoDate(start.getTime() + Math.round(span * m.share)), user.id, now, now)),
    env.DB.prepare("UPDATE ideas SET status = 'chosen' WHERE id = ?").bind(idea.id),
    env.DB.prepare("UPDATE idea_chats SET status = 'committed', project_id = ?, updated_at = ? WHERE id = ?").bind(projectId, now, chat.id),
  ];
  await env.DB.batch(statements);
  return { projectId, documentId, collectionId, papers: items.length, milestones: milestonePlan(idea).length, irb: idea.ethics?.review === "irb", track: TRACKS[idea.track]?.label, documentType: isAshesi ? `Ashesi ${PROJECT_TYPES[idea.track] || "project"} template` : "proposal template" };
}
