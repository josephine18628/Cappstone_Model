// Make the chosen idea a project: project + pre-filled proposal + evidence collection + milestones
import { json, readJson } from "../../../../lib/auth.js";
import * as ai from "../../../../lib/ai.js";
import { loadChat, loadProfile, listIdeas, addMessage } from "../../../../lib/ideas/store.js";
import { commitIdea } from "../../../../lib/ideas/commit.js";

const MAX_PROJECTS = 50;

export async function onRequestPost({ request, env, data, params }) {
  const chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  if (chat.status === "researching") return json({ error: "Wait for the search to finish." }, 409);
  const body = (await readJson(request)) || {};
  const idea = (await listIdeas(env, chat.id)).find((i) => i.id === body.ideaId);
  if (!idea) return json({ error: "Idea not found." }, 404);
  if (idea.status === "chosen") return json({ error: "This idea is already a project." }, 409);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").bind(data.user.id).first();
  if (n >= MAX_PROJECTS) return json({ error: `You can have up to ${MAX_PROJECTS} projects.` }, 400);

  const profile = await loadProfile(env, data.user);
  const result = await commitIdea(env, ai, { user: data.user, chat, idea, profile, meta: { userId: data.user.id, chatId: chat.id } });
  const message = await addMessage(env, chat.id, "assistant",
    `**${idea.title}** is now your project. I've set up your proposal (${result.documentType}) with your title, name and a first draft of Chapter 1, a collection of the ${result.papers} papers and datasets behind it, and ${result.milestones} milestones across your timeline.${result.irb ? " Because this project involves people, the second milestone is ethics (IRB) approval, and the proposal's Ethics section lists what the board will look for: get it approved before you record or survey anyone." : ""} Invite your teammates from the project page and they'll see everything.`,
    { committed: result });
  return json({ ...result, message }, 201);
}
