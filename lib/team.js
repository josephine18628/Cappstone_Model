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

// Invitation email in the style of a printed invite card: lime frame, white card, Open Peeps illustration.
// Email clients need inline styles, tables and PNG images (no SVG), so everything here is spelled out.
export function inviteHtml({ inviter, link, projects }) {
  const lime = "#9fd400";
  const accent = "#c3f53c";
  const pill = projects.length ? `Join ${projects.length === 1 ? `“${projects[0]}”` : `${projects.length} projects`}` : `Join ${inviter.name}'s team`;
  const font = "'Helvetica Neue',Helvetica,Arial,sans-serif";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:${lime};font-family:${font};color:#151515">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(inviter.name)} invited you to work together on Kowari.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${lime}"><tr><td align="center" style="padding:36px 14px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td align="center" style="color:#ffffff;font-size:30px;font-weight:800;letter-spacing:2px;padding-bottom:2px">INVITATION</td></tr>
    <tr><td align="center" style="color:#ffffff;font-size:17px;padding-bottom:24px">Kowari</td></tr>
    <tr><td style="background:#ffffff;border-radius:6px;padding:34px 28px 30px;box-shadow:0 18px 40px rgba(0,0,0,0.12)">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td align="center"><img src="${APP_ORIGIN}/assets/images/invite/kowari-logo.png" width="36" height="36" alt="Kowari" style="display:block;border:0;border-radius:8px"></td></tr>
        <tr><td align="center" style="font-size:12px;font-weight:700;padding-top:6px">Kowari</td></tr>
        <tr><td align="center" style="font-size:18px;padding:16px 0 8px;color:#151515">Your capstone, from first idea to final submission</td></tr>
        <tr><td align="center" style="padding:6px 0 4px"><img src="${APP_ORIGIN}/assets/images/invite/invite-hero.png" width="480" alt="Illustration of a student relaxing next to a calendar, books and plants" style="display:block;width:100%;max-width:480px;height:auto;border:0"></td></tr>
        <tr><td align="center" style="font-size:52px;line-height:1.05;font-weight:800;letter-spacing:-1.5px;padding:22px 0 18px;color:#151515">You’re Invited</td></tr>
        <tr><td align="center" style="padding-bottom:18px"><span style="display:inline-block;background:${accent};color:#151515;font-size:15px;font-weight:600;padding:10px 26px;border-radius:999px">${escapeHtml(pill)}</span></td></tr>
        <tr><td align="center" style="font-size:14px;line-height:1.65;color:#3c3c3c;padding:0 18px 22px">${escapeHtml(inviter.name)} (${escapeHtml(inviter.email)}) wants to work with you on Kowari, where students find validated ideas, research papers and datasets, plan milestones and write together.</td></tr>
        <tr><td align="center" style="padding-bottom:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#151515;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 30px;border-radius:999px">Accept invitation</a></td></tr>
        <tr><td align="center" style="font-size:12px;line-height:1.6;color:#7a7a7a;padding:0 10px 22px">This invite works for ${INVITE_DAYS} days. If the button doesn’t work, paste this link into your browser:<br><a href="${escapeHtml(link)}" style="color:#7a7a7a;word-break:break-all">${escapeHtml(link)}</a></td></tr>
        <tr><td style="border-top:1px solid #ececec;padding-top:18px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td align="center" style="font-size:13px;color:#151515">&#127760;&nbsp; <a href="${APP_ORIGIN}" style="color:#151515;text-decoration:none">kowari.visiostudioworks.com</a></td>
            <td align="center" style="font-size:13px;color:#151515">&#9993;&nbsp; <a href="mailto:kowari@visiostudioworks.com" style="color:#151515;text-decoration:none">kowari@visiostudioworks.com</a></td>
          </tr></table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="font-size:11px;color:#ffffff;padding-top:16px;line-height:1.5">If you weren’t expecting this invitation, you can ignore this email.<br>Illustration: Open Peeps by Pablo Stanley (CC0).</td></tr>
  </table>
</td></tr></table></body></html>`;
}

async function mail(env, message) {
  if (!env.MAILER) return "failed";
  try {
    const res = await env.MAILER.fetch("https://mailer.internal/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message) });
    const body = await res.json().catch(() => ({}));
    return res.ok && body.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

// An admin's feedback form, sent to the people it's for
export function sendFormEmail(env, { to, name, title, description, link }) {
  const intro = description ? description.slice(0, 400) : "We'd love to hear how Kowari is working for you. It only takes a couple of minutes.";
  const text = `Hi ${name},\n\n${title}\n\n${intro}\n\nAnswer here: ${link}\n\nThank you,\nThe Kowari team`;
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f5;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#151515">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:30px">
<tr><td><img src="${APP_ORIGIN}/assets/images/invite/kowari-logo.png" width="32" height="32" alt="Kowari" style="display:block;border-radius:7px"></td></tr>
<tr><td style="font-size:22px;font-weight:700;padding:18px 0 10px">${escapeHtml(title)}</td></tr>
<tr><td style="font-size:15px;line-height:1.6;color:#3c3c3c;padding-bottom:22px">Hi ${escapeHtml(name)}, ${escapeHtml(intro)}</td></tr>
<tr><td style="padding-bottom:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#151515;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px">Answer the form</a></td></tr>
<tr><td style="font-size:12px;line-height:1.6;color:#7a7a7a">You're receiving this because you have a Kowari account.</td></tr>
</table></td></tr></table></body></html>`;
  return mail(env, { to, subject: title, text, html });
}

// Confirmation for a new account email
export function sendEmailChangeEmail(env, { to, name, link }) {
  const text = `Hi ${name},\n\nConfirm that you want to use this address for your Kowari account:\n${link}\n\nThe link works for 24 hours. If you didn't ask for this, ignore this email and nothing will change.`;
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f5;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#151515">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:30px">
<tr><td><img src="${APP_ORIGIN}/assets/images/invite/kowari-logo.png" width="32" height="32" alt="Kowari" style="display:block;border-radius:7px"></td></tr>
<tr><td style="font-size:22px;font-weight:700;padding:18px 0 10px">Confirm your new email</td></tr>
<tr><td style="font-size:15px;line-height:1.6;color:#3c3c3c;padding-bottom:22px">Hi ${escapeHtml(name)}, confirm that you want to use <b>${escapeHtml(to)}</b> for your Kowari account.</td></tr>
<tr><td style="padding-bottom:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#151515;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px">Confirm email</a></td></tr>
<tr><td style="font-size:12px;line-height:1.6;color:#7a7a7a">The link works for 24 hours. If you didn't ask for this, ignore this email and nothing will change.</td></tr>
</table></td></tr></table></body></html>`;
  return mail(env, { to, subject: "Confirm your new email for Kowari", text, html });
}

// Sends through the private kowari-mailer Worker. Returns "sent" or "failed"; never throws.
export async function sendInviteEmail(env, { to, inviter, link, projects }) {
  const projectLine = projects.length ? `They've added you to: ${projects.join(", ")}.` : "";
  const text = [
    "YOU'RE INVITED",
    "",
    `${inviter.name} (${inviter.email}) invited you to join their team on Kowari, the capstone project platform.`,
    projectLine,
    "",
    `Accept the invitation: ${link}`,
    "",
    `The link works for ${INVITE_DAYS} days. If you weren't expecting this, you can ignore this email.`,
    "",
    "Kowari · https://kowari.visiostudioworks.com · kowari@visiostudioworks.com",
  ].join("\n");
  return mail(env, { to, subject: `You're invited: ${inviter.name} wants you on their Kowari team`, text, html: inviteHtml({ inviter, link, projects }), replyTo: inviter.email });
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
    "SELECT pm.role FROM project_members pm JOIN team_members t ON t.owner_id = ? AND t.member_id = ? WHERE pm.project_id = ? AND pm.email = ?"
  ).bind(project.owner_id, user.id, projectId, user.email).first();
  // role: owner | member; supervisor: true when they were added to review the work
  return assigned ? { project, role: "member", supervisor: assigned.role === "supervisor" } : null;
}
