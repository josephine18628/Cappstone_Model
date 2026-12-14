// All supervisor reviews in a project, newest first (for the project overview)
import { json } from "../../../../lib/auth.js";
import { visibleProject } from "../../../../lib/team.js";
import { loadReviews } from "../../../../lib/reviews.js";

export async function onRequestGet({ env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  return json({ reviews: await loadReviews(env, "r.project_id = ?", access.project.id), supervisor: Boolean(access.supervisor) });
}
