// Like or dismiss an idea; liked ideas stay in the coach's view across searches
import { json, readJson } from "../../../../../lib/auth.js";
import { loadChat } from "../../../../../lib/ideas/store.js";

export async function onRequestPatch({ request, env, data, params }) {
  const chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  const body = (await readJson(request)) || {};
  if (!["new", "liked", "dismissed"].includes(body.status)) return json({ error: "Unknown status." }, 400);
  const res = await env.DB.prepare("UPDATE ideas SET status = ? WHERE id = ? AND chat_id = ? AND status != 'chosen'").bind(body.status, params.ideaId, chat.id).run();
  if (!res.meta.changes) return json({ error: "Idea not found." }, 404);
  return json({ ok: true });
}
