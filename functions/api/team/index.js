// Everything the Team page needs: my team, my pending invites, teams I'm in, and invites sent to me
import { json } from "../../../lib/auth.js";

export async function onRequestGet({ env, data }) {
  const me = data.user;
  const now = Date.now();
  const [members, invites, memberships, incoming] = await env.DB.batch([
    env.DB.prepare("SELECT u.id, u.name, u.email, t.joined_at FROM team_members t JOIN users u ON u.id = t.member_id WHERE t.owner_id = ? ORDER BY t.joined_at").bind(me.id),
    env.DB.prepare("SELECT id, email, email_status, created_at, expires_at FROM invites WHERE owner_id = ? AND status = 'pending' ORDER BY created_at DESC").bind(me.id),
    env.DB.prepare("SELECT u.id, u.name, u.email, t.joined_at FROM team_members t JOIN users u ON u.id = t.owner_id WHERE t.member_id = ? ORDER BY t.joined_at").bind(me.id),
    env.DB.prepare("SELECT i.id, i.created_at, u.name, u.email FROM invites i JOIN users u ON u.id = i.owner_id WHERE i.email = ? AND i.status = 'pending' AND i.expires_at > ? AND i.owner_id != ? AND NOT EXISTS (SELECT 1 FROM team_members t WHERE t.owner_id = i.owner_id AND t.member_id = ?)").bind(me.email, now, me.id, me.id),
  ]);
  return json({
    members: members.results.map((m) => ({ id: m.id, name: m.name, email: m.email, joinedAt: m.joined_at })),
    invites: invites.results.map((i) => ({ id: i.id, email: i.email, emailStatus: i.email_status, createdAt: i.created_at, expired: i.expires_at <= now })),
    memberships: memberships.results.map((m) => ({ ownerId: m.id, name: m.name, email: m.email, joinedAt: m.joined_at })),
    incoming: incoming.results.map((i) => ({ id: i.id, name: i.name, email: i.email, createdAt: i.created_at })),
  });
}
