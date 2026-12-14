// Idea chats in D1: the conversation, the brief, the research corpus and the ideas it produced.
const parse = (s, fallback) => {
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};

export async function loadChat(env, id, userId) {
  const row = await env.DB.prepare("SELECT * FROM idea_chats WHERE id = ? AND user_id = ?").bind(id, userId).first();
  return row ? hydrate(row) : null;
}

export function hydrate(row) {
  return {
    id: row.id, userId: row.user_id, mode: row.mode, tracks: parse(row.tracks, []), title: row.title, status: row.status,
    brief: parse(row.brief, {}), coverage: parse(row.coverage, {}), corpus: parse(row.corpus, null),
    researchStartedAt: row.research_started_at, researchError: row.research_error, projectId: row.project_id,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export const publicChat = (c) => ({
  id: c.id, mode: c.mode, tracks: c.tracks, title: c.title, status: c.status, brief: c.brief, coverage: c.coverage,
  researchError: c.researchError, projectId: c.projectId, createdAt: c.createdAt, updatedAt: c.updatedAt,
  stats: c.corpus ? c.corpus.stats : null, gapCount: c.corpus ? c.corpus.gaps.length : 0,
});

export async function saveChat(env, id, fields) {
  const map = { tracks: "tracks", title: "title", status: "status", brief: "brief", coverage: "coverage", corpus: "corpus", researchStartedAt: "research_started_at", researchError: "research_error", projectId: "project_id" };
  const sets = [];
  const values = [];
  for (const [k, col] of Object.entries(map)) {
    if (!(k in fields)) continue;
    sets.push(`${col} = ?`);
    const v = fields[k];
    values.push(v !== null && typeof v === "object" ? JSON.stringify(v) : v);
  }
  sets.push("updated_at = ?");
  values.push(Date.now());
  await env.DB.prepare(`UPDATE idea_chats SET ${sets.join(", ")} WHERE id = ?`).bind(...values, id).run();
}

export async function addMessage(env, chatId, role, content, data = null) {
  const now = Date.now();
  const row = await env.DB.prepare("INSERT INTO idea_messages (chat_id, role, content, data, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
    .bind(chatId, role, content || "", data ? JSON.stringify(data) : null, now).first();
  return { id: row.id, role, content: content || "", data, createdAt: now };
}

export async function listMessages(env, chatId) {
  const { results } = await env.DB.prepare("SELECT id, role, content, data, created_at FROM idea_messages WHERE chat_id = ? ORDER BY id").bind(chatId).all();
  return results.map((m) => ({ id: m.id, role: m.role, content: m.content, data: parse(m.data, null), createdAt: m.created_at }));
}

export async function listIdeas(env, chatId) {
  const { results } = await env.DB.prepare("SELECT * FROM ideas WHERE chat_id = ? ORDER BY batch DESC, rank").bind(chatId).all();
  return results.map((r) => ({ id: r.id, batch: r.batch, rank: r.rank, status: r.status, createdAt: r.created_at, ...parse(r.data, {}), track: r.track, title: r.title }));
}

export async function saveIdeas(env, chat, ideas) {
  const last = await env.DB.prepare("SELECT MAX(batch) AS b FROM ideas WHERE chat_id = ?").bind(chat.id).first();
  const batch = (last && last.b ? last.b : 0) + 1;
  const now = Date.now();
  const rows = ideas.map((idea, rank) => ({ id: crypto.randomUUID(), rank, idea }));
  if (rows.length) {
    await env.DB.batch(rows.map((r) => env.DB.prepare("INSERT INTO ideas (id, chat_id, user_id, batch, rank, track, title, data, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)")
      .bind(r.id, chat.id, chat.userId, batch, r.rank, r.idea.track, r.idea.title, JSON.stringify(r.idea), now)));
  }
  return { batch, ids: rows.map((r) => r.id) };
}

// The onboarding profile, as the coach and the commit step use it
export async function loadProfile(env, user) {
  const p = await env.DB.prepare("SELECT * FROM user_profiles WHERE user_id = ?").bind(user.id).first();
  const school = p && p.school_id ? await env.DB.prepare("SELECT id, name, country, country_code FROM schools WHERE id = ?").bind(p.school_id).first() : null;
  return {
    name: user.name,
    role: p ? p.role : null,
    school,
    programme: p ? p.programme : null,
    level: p ? p.level : null,
    graduationYear: p ? p.graduation_year : null,
    interests: p ? parse(p.interests, []) : [],
    stage: p ? p.stage : null,
    goals: p ? parse(p.goals, []) : [],
  };
}

// Earlier turns as model messages: research results become a short assistant note
export function historyForModel(messages, limit = 18) {
  return messages.slice(-limit).map((m) => {
    if (m.role === "user") return { role: "user", content: m.content };
    if (m.role === "research") return { role: "assistant", content: `[Research finished: ${m.content}]` };
    return { role: "assistant", content: m.content };
  });
}
