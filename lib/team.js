// Teams, invites and projects.
import { sha256, b64url, normalizeEmail, isValidEmail } from "./auth.js";

export const APP_ORIGIN = "https://kowari.visiostudioworks.com";
export const INVITE_DAYS = 14;
export const STAGES = ["idea", "proposal", "research", "building", "writing", "submitted"];

export { normalizeEmail, isValidEmail };

export function cleanText(value, max) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function cleanBlock(value, max) {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";
}

export async function newInviteToken() {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  return { token, hash: await sha256(token) };
}

export const inviteLink = (token) => `${APP_ORIGIN}/invite?token=${token}`;

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Sends through the private kowari-mailer Worker. Returns "sent" or "failed"; never throws.
export async function sendInviteEmail(env, { to, inviter, link, projects }) {
  if (!env.MAILER) return "failed";
  const projectLine = projects.length ? `They've added you to: ${projects.join(", ")}.` : "";
  const text = [
    `${inviter.name} (${inviter.email}) invited you to join their team on Kowari, the capstone project platform.`,
    projectLine,
    "",
    `Accept the invite: ${link}`,
    "",
    `The link works for ${INVITE_DAYS} days. If you weren't expecting this, you can ignore this email.`,
  ].filter((l) => l !== null).join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#202020">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:18px;font-weight:bold;padding-bottom:20px">Kowari</td></tr>
<tr><td style="font-size:22px;font-weight:bold;line-height:1.3;padding-bottom:12px">${escapeHtml(inviter.name)} invited you to their team</td></tr>
<tr><td style="font-size:15px;line-height:1.6;color:#4a4a4a;padding-bottom:20px">${escapeHtml(inviter.name)} (${escapeHtml(inviter.email)}) wants to work with you on Kowari, the platform for capstone projects: ideas, research, writing and teamwork in one place.${projectLine ? `<br><br>${escapeHtml(projectLine)}` : ""}</td></tr>
<tr><td style="padding-bottom:24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#4928fd;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:999px">Accept invite</a></td></tr>
<tr><td style="font-size:13px;line-height:1.6;color:#747474">The link works for ${INVITE_DAYS} days. If the button doesn't work, copy this address into your browser:<br><span style="word-break:break-all">${escapeHtml(link)}</span><br><br>If you weren't expecting this, you can ignore this email.</td></tr>
</table></td></tr></table></body></html>`;
  try {
    const res = await env.MAILER.fetch("https://mailer.internal/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to, subject: `${inviter.name} invited you to their team on Kowari`, text, html, replyTo: inviter.email }),
    });
    const body = await res.json().catch(() => ({}));
    return res.ok && body.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export async function isTeamMember(env, ownerId, userId) {
  return !!(await env.DB.prepare("SELECT 1 FROM team_members WHERE owner_id = ? AND member_id = ?").bind(ownerId, userId).first());
}

// Who can be assigned to the owner's projects: accepted members and people with a pending invite
export async function assignableEmails(env, ownerId) {
  const { results } = await env.DB.prepare(
    `SELECT u.email FROM team_members t JOIN users u ON u.id = t.member_id WHERE t.owner_id = ?1
     UNION SELECT email FROM invites WHERE owner_id = ?1 AND status = 'pending' AND expires_at > ?2`
  ).bind(ownerId, Date.now()).all();
  return new Set(results.map((r) => r.email));
}

// Accept an invite for a signed-in user: join the team and carry project assignments over to their email
export async function acceptInvite(env, invite, user) {
  const now = Date.now();
  const statements = [
    env.DB.prepare("INSERT OR IGNORE INTO team_members (owner_id, member_id, joined_at) VALUES (?, ?, ?)").bind(invite.owner_id, user.id, now),
    env.DB.prepare("UPDATE invites SET status = 'accepted', accepted_by = ?, updated_at = ? WHERE id = ?").bind(user.id, now, invite.id),
  ];
  if (invite.email !== user.email) {
    statements.push(
      env.DB.prepare(
        "UPDATE OR IGNORE project_members SET email = ? WHERE email = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)"
      ).bind(user.email, invite.email, invite.owner_id)
    );
  }
  await env.DB.batch(statements);
}

// Projects a user can see: their own, plus ones in teams they belong to where they're assigned
export async function visibleProject(env, projectId, user) {
  const project = await env.DB.prepare("SELECT * FROM projects WHERE id = ?").bind(projectId).first();
  if (!project) return null;
  if (project.owner_id === user.id) return { project, role: "owner" };
  const assigned = await env.DB.prepare(
    "SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = ? AND t.member_id = ? WHERE pm.project_id = ? AND pm.email = ?"
  ).bind(project.owner_id, user.id, projectId, user.email).first();
  return assigned ? { project, role: "member" } : null;
}
