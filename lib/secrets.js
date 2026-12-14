// Reading secrets the way Cloudflare can deliver them:
//  - an encrypted environment secret: a string on env (the usual case)
//  - a Secrets Store binding: an object whose get() returns the value
// Names are matched exactly first, then case-insensitively (dashboards often show names in capitals, so a
// secret saved as "GitHub_TOKEN" looks like GITHUB_TOKEN but isn't env.GITHUB_TOKEN).

function keyFor(env, name) {
  if (!env) return null;
  if (name in env) return name;
  return Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase()) || null;
}

// The value, or "" when it's missing or empty
export async function readSecret(env, ...names) {
  for (const name of names) {
    const key = keyFor(env, name);
    if (!key) continue;
    const v = env[key];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (v && typeof v.get === "function") {
      try {
        const got = await v.get();
        if (typeof got === "string" && got.trim()) return got.trim();
      } catch {
        // an unreadable binding counts as missing
      }
    }
  }
  return "";
}

// What a secret looks like, for Admin → Status. Never the value or its length.
//   { name, found: "text" | "empty" | "store" | "store-empty" | "other" | "missing", savedAs }
export async function describeSecret(env, name) {
  const key = keyFor(env, name);
  if (!key) return { name, found: "missing" };
  const v = env[key];
  const savedAs = key !== name ? key : undefined;
  if (typeof v === "string") return { name, savedAs, found: v.trim() ? "text" : "empty" };
  if (v && typeof v.get === "function") {
    let got = "";
    try { got = await v.get(); } catch {}
    return { name, savedAs, found: typeof got === "string" && got.trim() ? "store" : "store-empty" };
  }
  return { name, savedAs, found: "other" };
}

// Every secret Kowari reads, with what it's for (Admin → Status lists them)
export const SECRETS = [
  { name: "TURNSTILE_SECRET", required: true, purpose: "Bot protection on sign-up and log-in" },
  { name: "GITHUB_TOKEN", purpose: "GitHub search: 30 searches a minute and the per-idea check" },
  { name: "GITHUB_APP_CLIENT_SECRET", aliases: ["GITHUB_CLIENT_SECRET"], purpose: "Connecting people's GitHub accounts to projects (the Kowari GitHub App)" },
  { name: "KOWARI_SECRET_KEY", purpose: "Encrypts connected accounts' tokens (32 random bytes, base64)" },
  { name: "SEMANTIC_SCHOLAR_API", aliases: ["S2_API_KEY"], purpose: "Semantic Scholar's own rate limit for Kowari" },
  { name: "OPENALEX_API", aliases: ["OPENALEX_API_KEY"], purpose: "OpenAlex's own daily budget for Kowari" },
  { name: "CORE_API", purpose: "CORE search and full texts" },
  { name: "DATA_GOV_API", purpose: "Data.gov fallback search" },
  { name: "KAGGLE_USERNAME", purpose: "Kaggle dataset search (with KAGGLE_KEY)" },
  { name: "KAGGLE_KEY", purpose: "Kaggle dataset search (with KAGGLE_USERNAME)" },
];

// Where each secret's value came from when the middleware resolved it: "text", "renamed" (saved under another
// capitalisation), "store" (Secrets Store binding), "empty" or "missing"
export const secretSources = {};
const resolved = new WeakSet();

// Make every secret a plain string at its expected name, once per worker, so the rest of Kowari can read
// env.NAME directly whether it was saved as text, under another capitalisation, or in the Secrets Store
export async function resolveSecrets(env) {
  if (!env || resolved.has(env)) return;
  resolved.add(env);
  for (const s of SECRETS) {
    for (const name of [s.name, ...(s.aliases || [])]) {
      const before = await describeSecret(env, name);
      if (before.found === "missing" && name !== s.name) continue;
      const value = await readSecret(env, name);
      const source = value ? (before.found === "store" ? "store" : before.savedAs ? "renamed" : "text") : before.found === "missing" ? "missing" : "empty";
      if (!secretSources[s.name] || source !== "missing") secretSources[s.name] = { source, savedAs: before.savedAs || (name !== s.name ? name : undefined) };
      if (value && env[name] !== value) {
        try { env[name] = value; } catch {}
      }
      if (value && name !== s.name && !env[s.name]) {
        try { env[s.name] = value; } catch {}
      }
      if (value) break;
    }
  }
}

// For tests
export function resetSecrets() {
  for (const k of Object.keys(secretSources)) delete secretSources[k];
}
