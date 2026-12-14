// Feedback forms: admins build them from blocks (like Tally), send them to everyone or to people at
// particular schools (optionally only some roles), and read the answers.

export const QUESTION_TYPES = {
  short: "Short answer",
  long: "Long answer",
  email: "Email",
  number: "Number",
  choice: "Multiple choice",
  checkboxes: "Checkboxes",
  dropdown: "Dropdown",
  rating: "Rating",
  scale: "Linear scale",
  date: "Date",
};
export const LAYOUT_TYPES = { heading: "Heading", text: "Text", divider: "Divider", page: "Page break" };
export const ROLES = ["student", "postgraduate", "supervisor", "researcher", "other"];
export const STATUSES = ["draft", "live", "closed"];
export const MAX_BLOCKS = 100;
const MAX_OPTIONS = 30;

const str = (v, max) => (typeof v === "string" ? v.replace(/\s+$/g, "").slice(0, max) : "");
const id = (v) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : crypto.randomUUID().slice(0, 8));
const clampInt = (v, min, max, fallback) => (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : fallback);

export const isQuestion = (b) => Object.prototype.hasOwnProperty.call(QUESTION_TYPES, b.type);
const hasOptions = (b) => b.type === "choice" || b.type === "checkboxes" || b.type === "dropdown";

// Whatever the builder sends, keep only well-formed blocks with unique ids
export function cleanBlocks(input) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(input) ? input.slice(0, MAX_BLOCKS) : []) {
    if (!raw || (!isQuestion(raw) && !LAYOUT_TYPES[raw.type])) continue;
    let blockId = id(raw.id);
    while (seen.has(blockId)) blockId = crypto.randomUUID().slice(0, 8);
    seen.add(blockId);
    const b = { id: blockId, type: raw.type };
    if (raw.type === "heading" || raw.type === "text") b.text = str(raw.text, raw.type === "heading" ? 200 : 2000);
    if (isQuestion(raw)) {
      b.label = str(raw.label, 300);
      b.help = str(raw.help, 500);
      b.required = Boolean(raw.required);
      if (["short", "long", "email", "number"].includes(raw.type)) b.placeholder = str(raw.placeholder, 120);
    }
    if (hasOptions(raw)) {
      const options = [];
      for (const o of Array.isArray(raw.options) ? raw.options.slice(0, MAX_OPTIONS) : []) {
        const label = str(typeof o === "string" ? o : o && o.label, 200).trim();
        if (label && !options.some((x) => x.label === label)) options.push({ id: id(o && o.id), label });
      }
      b.options = options.length ? options : [{ id: id(), label: "Option 1" }];
      if (raw.type !== "dropdown") b.other = Boolean(raw.other);
    }
    if (raw.type === "rating") b.max = clampInt(raw.max, 3, 10, 5);
    if (raw.type === "scale") {
      b.min = clampInt(raw.min, 0, 1, 1);
      b.max = clampInt(raw.max, 2, 10, 5);
      b.minLabel = str(raw.minLabel, 60);
      b.maxLabel = str(raw.maxLabel, 60);
    }
    out.push(b);
  }
  return out;
}

export function cleanSettings(input) {
  const s = input && typeof input === "object" ? input : {};
  return {
    thankYou: str(s.thankYou, 600) || "Thank you! Your answers help us make Kowari better.",
    submitLabel: str(s.submitLabel, 40) || "Submit",
  };
}

export function cleanAudience(input) {
  const a = input && typeof input === "object" ? input : {};
  const roles = (Array.isArray(a.roles) ? a.roles : []).filter((r) => ROLES.includes(r));
  const schoolIds = [...new Set((Array.isArray(a.schoolIds) ? a.schoolIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  return { type: a.type === "schools" && schoolIds.length ? "schools" : "all", schoolIds: a.type === "schools" ? schoolIds : [], roles };
}

// SQL that matches the people a form is for (users u LEFT JOIN user_profiles p)
export function audienceWhere(audience) {
  const clauses = [];
  const args = [];
  if (audience.type === "schools") {
    clauses.push(`p.school_id IN (${audience.schoolIds.map(() => "?").join(", ")})`);
    args.push(...audience.schoolIds);
  }
  if (audience.roles.length) {
    clauses.push(`p.role IN (${audience.roles.map(() => "?").join(", ")})`);
    args.push(...audience.roles);
  }
  return { where: clauses.length ? clauses.join(" AND ") : "1 = 1", args };
}

export const audienceFits = (audience, profile) =>
  (audience.type !== "schools" || audience.schoolIds.includes(Number(profile && profile.school_id))) &&
  (!audience.roles.length || audience.roles.includes(profile && profile.role));

export async function countAudience(env, audience) {
  const { where, args } = audienceWhere(audience);
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE ${where}`).bind(...args).first();
  return row.n;
}

export function parseForm(row) {
  const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
  return {
    id: row.id, title: row.title, description: row.description, status: row.status,
    blocks: parse(row.blocks, []), settings: cleanSettings(parse(row.settings, {})), audience: cleanAudience(parse(row.audience, {})),
    createdAt: row.created_at, updatedAt: row.updated_at, publishedAt: row.published_at, closedAt: row.closed_at, emailedAt: row.emailed_at,
  };
}

// The form as a respondent sees it (no audience or admin details)
export const publicForm = (f) => ({ id: f.id, title: f.title, description: f.description, blocks: f.blocks, settings: f.settings, status: f.status });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Check answers against the form. Returns { answers } (only known questions, normalised) or { errors: { blockId: message } }.
export function validateAnswers(blocks, input) {
  const given = input && typeof input === "object" ? input : {};
  const answers = {};
  const errors = {};
  for (const b of blocks.filter(isQuestion)) {
    let v = given[b.id];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
    if (empty) {
      if (b.required) errors[b.id] = "This question needs an answer.";
      continue;
    }
    const optionIds = (b.options || []).map((o) => o.id);
    switch (b.type) {
      case "short": case "long":
        v = String(v).trim().slice(0, b.type === "long" ? 5000 : 500);
        break;
      case "email":
        v = String(v).trim().slice(0, 254);
        if (!EMAIL.test(v)) errors[b.id] = "Enter a valid email address.";
        break;
      case "number":
        v = Number(v);
        if (!Number.isFinite(v)) errors[b.id] = "Enter a number.";
        break;
      case "date":
        v = String(v);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) errors[b.id] = "Enter a date.";
        break;
      case "rating":
        v = Number(v);
        if (!Number.isInteger(v) || v < 1 || v > b.max) errors[b.id] = "Choose a rating.";
        break;
      case "scale":
        v = Number(v);
        if (!Number.isInteger(v) || v < b.min || v > b.max) errors[b.id] = "Choose a value on the scale.";
        break;
      case "choice": case "dropdown": {
        const other = v && typeof v === "object" && b.other ? String(v.other || "").trim().slice(0, 300) : "";
        if (other) v = { other };
        else if (!optionIds.includes(v)) errors[b.id] = "Choose one of the options.";
        break;
      }
      case "checkboxes": {
        const list = Array.isArray(v) ? v : [v];
        const picked = list.filter((x) => typeof x === "string" && optionIds.includes(x));
        const other = b.other ? String((list.find((x) => x && typeof x === "object") || {}).other || "").trim().slice(0, 300) : "";
        v = other ? [...picked, { other }] : picked;
        if (!v.length) {
          if (b.required) errors[b.id] = "This question needs an answer.";
          continue;
        }
        break;
      }
    }
    if (!errors[b.id]) answers[b.id] = v;
  }
  return Object.keys(errors).length ? { errors } : { answers };
}

// An answer as plain text (for tables and CSV)
export function answerText(block, value) {
  if (value === undefined || value === null) return "";
  const label = (oid) => ((block.options || []).find((o) => o.id === oid) || {}).label || "";
  if (block.type === "choice" || block.type === "dropdown") return typeof value === "object" ? `Other: ${value.other}` : label(value);
  if (block.type === "checkboxes") return (Array.isArray(value) ? value : []).map((x) => (typeof x === "object" ? `Other: ${x.other}` : label(x))).join("; ");
  if (block.type === "rating") return `${value} / ${block.max}`;
  return String(value);
}

// Per-question summary: counts for choices, averages and distributions for ratings and scales, recent text
export function summarize(blocks, responses) {
  return blocks.filter(isQuestion).map((b) => {
    const values = responses.map((r) => r.answers[b.id]).filter((v) => v !== undefined && v !== null && v !== "");
    const base = { id: b.id, type: b.type, label: b.label, answered: values.length };
    if (b.type === "choice" || b.type === "dropdown" || b.type === "checkboxes") {
      const counts = Object.fromEntries((b.options || []).map((o) => [o.id, 0]));
      const others = [];
      for (const v of values) {
        for (const x of b.type === "checkboxes" ? v : [v]) {
          if (x && typeof x === "object") others.push(x.other);
          else if (counts[x] !== undefined) counts[x]++;
        }
      }
      const options = (b.options || []).map((o) => ({ label: o.label, count: counts[o.id] }));
      if (others.length) options.push({ label: "Other", count: others.length });
      return { ...base, options, others: others.slice(-20).reverse() };
    }
    if (b.type === "rating" || b.type === "scale") {
      const min = b.type === "rating" ? 1 : b.min;
      const dist = Array.from({ length: b.max - min + 1 }, (_, i) => ({ value: min + i, count: values.filter((v) => v === min + i).length }));
      const average = values.length ? values.reduce((a, v) => a + v, 0) / values.length : null;
      return { ...base, average, min, max: b.max, distribution: dist, minLabel: b.minLabel || "", maxLabel: b.maxLabel || "" };
    }
    if (b.type === "number") {
      const nums = values.map(Number);
      return { ...base, average: nums.length ? nums.reduce((a, v) => a + v, 0) / nums.length : null, min: nums.length ? Math.min(...nums) : null, max: nums.length ? Math.max(...nums) : null };
    }
    return { ...base, recent: values.slice(-30).reverse().map(String) };
  });
}

const csvCell = (v) => {
  const s = String(v ?? "");
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(blocks, responses) {
  const questions = blocks.filter(isQuestion);
  const head = ["Submitted", "Name", "Email", "School", "Role", ...questions.map((q) => q.label || QUESTION_TYPES[q.type])];
  const rows = responses.map((r) => [new Date(r.createdAt).toISOString(), r.name, r.email, r.school || "", r.role || "", ...questions.map((q) => answerText(q, r.answers[q.id]))]);
  return [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
