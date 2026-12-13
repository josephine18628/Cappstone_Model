// Choose a DiceBear profile picture (style + seed)
import { json, readJson, AVATAR_STYLES } from "../../../lib/auth.js";

export async function onRequestPut({ request, env, data }) {
  const body = (await readJson(request)) || {};
  if (!AVATAR_STYLES.includes(body.style)) return json({ error: "Pick one of the available styles." }, 400);
  const seed = typeof body.seed === "string" ? body.seed.trim() : "";
  if (!/^[\w .-]{1,64}$/.test(seed)) return json({ error: "Invalid picture." }, 400);
  await env.DB.prepare("UPDATE users SET avatar_style = ?, avatar_seed = ? WHERE id = ?").bind(body.style, seed, data.user.id).run();
  return json({ ok: true, avatar: { style: body.style, seed } });
}
