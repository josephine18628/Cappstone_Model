// Onboarding profile: read it, or save it and let the user into the app
import { json, readJson } from "../../lib/auth.js";
import { readProfile, shapeSchool } from "../../lib/profile.js";

export async function onRequestGet({ env, data }) {
  const p = await env.DB.prepare("SELECT * FROM user_profiles WHERE user_id = ?").bind(data.user.id).first();
  const school = p && p.school_id ? await env.DB.prepare("SELECT * FROM schools WHERE id = ?").bind(p.school_id).first() : null;
  return json({
    onboarded: Boolean(data.user.onboarded_at),
    profile: p ? {
      role: p.role, roleOther: p.role_other, school: shapeSchool(school), programme: p.programme, level: p.level,
      graduationYear: p.graduation_year, interests: JSON.parse(p.interests), stage: p.stage, goals: JSON.parse(p.goals),
    } : null,
  });
}

export async function onRequestPut({ request, env, data }) {
  const { profile, error } = readProfile((await readJson(request)) || {});
  if (error) return json({ error }, 400);
  if (profile.schoolId !== null && !(await env.DB.prepare("SELECT id FROM schools WHERE id = ?").bind(profile.schoolId).first())) {
    return json({ error: "Choose your school again." }, 400);
  }
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO user_profiles (user_id, role, role_other, school_id, programme, level, graduation_year, interests, stage, goals, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, role_other = excluded.role_other, school_id = excluded.school_id,
         programme = excluded.programme, level = excluded.level, graduation_year = excluded.graduation_year,
         interests = excluded.interests, stage = excluded.stage, goals = excluded.goals, updated_at = excluded.updated_at`
    ).bind(data.user.id, profile.role, profile.roleOther, profile.schoolId, profile.programme, profile.level, profile.graduationYear,
      JSON.stringify(profile.interests), profile.stage, JSON.stringify(profile.goals), now),
    env.DB.prepare("UPDATE users SET onboarded_at = COALESCE(onboarded_at, ?) WHERE id = ?").bind(now, data.user.id),
  ]);
  return json({ ok: true });
}
