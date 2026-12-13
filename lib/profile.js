// Onboarding profile: who the user is, their school and what they're interested in.
export const ROLES = ["student", "postgraduate", "supervisor", "researcher", "other"];
export const STAGES = ["exploring", "idea", "proposal", "building", "writing", "done", "none"];
export const GOALS = ["papers", "datasets", "ideas", "writing", "diagrams", "team", "milestones"];

export const schoolKey = (name) => String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
export const cleanName = (name) => String(name || "").trim().replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f<>]/g, "");

export const shapeSchool = (s) => (s ? { id: s.id, name: s.name, country: s.country, countryCode: s.country_code, domain: s.domain, added: s.source === "user" } : null);

const list = (value, allowed, max, len) =>
  [...new Set((Array.isArray(value) ? value : []).map((v) => cleanName(v).slice(0, len)).filter(Boolean))]
    .filter((v) => !allowed || allowed.includes(v))
    .slice(0, max);

// Returns { profile } or { error }
export function readProfile(body) {
  const role = ROLES.includes(body.role) ? body.role : null;
  if (!role) return { error: "Choose what best describes you." };
  const roleOther = role === "other" ? cleanName(body.roleOther).slice(0, 60) : null;
  if (role === "other" && !roleOther) return { error: "Tell us what you do." };
  const schoolId = Number.isInteger(body.schoolId) ? body.schoolId : null;
  const year = body.graduationYear === null || body.graduationYear === "" || body.graduationYear === undefined ? null : Number(body.graduationYear);
  const nowYear = new Date().getFullYear();
  if (year !== null && (!Number.isInteger(year) || year < nowYear - 10 || year > nowYear + 10)) return { error: "Check the graduation year." };
  return {
    profile: {
      role,
      roleOther,
      schoolId,
      programme: cleanName(body.programme).slice(0, 100) || null,
      level: cleanName(body.level).slice(0, 40) || null,
      graduationYear: year,
      interests: list(body.interests, null, 15, 40),
      stage: STAGES.includes(body.stage) ? body.stage : null,
      goals: list(body.goals, GOALS, GOALS.length, 20),
    },
  };
}
