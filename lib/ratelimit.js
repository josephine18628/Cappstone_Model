// Sliding-window rate limits stored in D1 (auth_attempts table).
import { json } from "./auth.js";

export const LIMITS = {
  loginIp: { kind: "login_ip", max: 10, windowMs: 15 * 60 * 1000 },
  loginEmail: { kind: "login_fail_email", max: 5, windowMs: 15 * 60 * 1000 },
  signupIp: { kind: "signup_ip", max: 5, windowMs: 60 * 60 * 1000 },
  invites: { kind: "invite_owner", max: 30, windowMs: 24 * 60 * 60 * 1000 },
  passwordCheck: { kind: "password_check", max: 5, windowMs: 15 * 60 * 1000 },
  emailChange: { kind: "email_change", max: 5, windowMs: 24 * 60 * 60 * 1000 },
  schoolAdd: { kind: "school_add", max: 10, windowMs: 24 * 60 * 60 * 1000 },
  diagramRender: { kind: "diagram_render", max: 400, windowMs: 60 * 60 * 1000 },
  ideaMessage: { kind: "idea_message", max: 150, windowMs: 60 * 60 * 1000 },
  ideaResearch: { kind: "idea_research", max: 8, windowMs: 24 * 60 * 60 * 1000 },
  ideaChats: { kind: "idea_chat", max: 20, windowMs: 24 * 60 * 60 * 1000 },
  voice: { kind: "voice", max: 120, windowMs: 60 * 60 * 1000 },
  latexCompile: { kind: "latex_compile", max: 240, windowMs: 60 * 60 * 1000 },
  oauthRegister: { kind: "oauth_register", max: 30, windowMs: 60 * 60 * 1000 },
  agentTokens: { kind: "agent_token", max: 20, windowMs: 24 * 60 * 60 * 1000 },
  datasetFile: { kind: "dataset_file", max: 60, windowMs: 60 * 60 * 1000 },
};

export function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

// Returns seconds until the caller may try again, or 0 if under the limit
export async function retryAfter(env, limit, key) {
  const since = Date.now() - limit.windowMs;
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM auth_attempts WHERE kind = ? AND key = ? AND created_at > ?"
  ).bind(limit.kind, key, since).first();
  if (!row || row.n < limit.max) return 0;
  return Math.max(1, Math.ceil((row.oldest + limit.windowMs - Date.now()) / 1000));
}

export async function recordAttempt(env, limit, key) {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO auth_attempts (kind, key, created_at) VALUES (?, ?, ?)").bind(limit.kind, key, now).run();
  // Occasionally prune rows older than the longest window
  if (Math.random() < 0.02) {
    await env.DB.prepare("DELETE FROM auth_attempts WHERE created_at < ?").bind(now - 24 * 60 * 60 * 1000).run();
  }
}

export async function clearAttempts(env, limit, key) {
  await env.DB.prepare("DELETE FROM auth_attempts WHERE kind = ? AND key = ?").bind(limit.kind, key).run();
}

export function tooManyRequests(seconds, message) {
  const minutes = Math.ceil(seconds / 60);
  return json(
    { error: `${message} Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` },
    429,
    { "Retry-After": String(seconds) }
  );
}
