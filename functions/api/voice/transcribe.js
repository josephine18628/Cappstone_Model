// Voice input: the browser records the student speaking, this turns it into text (Whisper on Workers AI).
// The body is the raw audio (WebM/Opus from Chrome and Firefox, MP4/AAC from Safari).
import { json } from "../../../lib/auth.js";
import { transcribe } from "../../../lib/ai.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../lib/ratelimit.js";
import { loadProfile } from "../../../lib/ideas/store.js";

const MAX_BYTES = 8 * 1024 * 1024; // about 3 minutes of speech in any browser format
const AUDIO = /^audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac|x-m4a)\b/i;
// Place and language names Whisper tends to mishear ("Twi" as "Chui"), by the student's country.
// A natural sentence primes Whisper far better than a keyword list (measured).
const LOCAL_TERMS = {
  Ghana: { places: "Accra, Kumasi and Tamale", languages: "Twi, Fante, Ewe, Ga and Dagbani" },
  Nigeria: { places: "Lagos, Abuja and Kano", languages: "Yoruba, Igbo, Hausa and Pidgin" },
  Kenya: { places: "Nairobi, Mombasa and Kisumu", languages: "Swahili, Kikuyu and Luo" },
  "South Africa": { places: "Johannesburg, Cape Town and Durban", languages: "isiZulu, isiXhosa, Afrikaans and Sesotho" },
  Rwanda: { places: "Kigali and Huye", languages: "Kinyarwanda and French" },
  Uganda: { places: "Kampala and Gulu", languages: "Luganda and Swahili" },
};

export function speechHint(profile) {
  const school = profile.school || {};
  const local = LOCAL_TERMS[school.country];
  const where = school.name ? ` at ${school.name}${school.country ? ` in ${school.country}` : ""}` : "";
  return [
    `A student${where} describes a capstone project idea${local ? `, mentioning places like ${local.places} and languages like ${local.languages}` : ""}.`,
    profile.programme ? `They study ${profile.programme}.` : "",
    profile.interests && profile.interests.length ? `They're interested in ${profile.interests.slice(0, 6).join(", ")}.` : "",
  ].filter(Boolean).join(" ");
}

export async function onRequestPost({ request, env, data }) {
  const type = request.headers.get("Content-Type") || "";
  if (!AUDIO.test(type)) return json({ error: "Send the recording as audio." }, 415);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BYTES) return json({ error: "That recording is too long. Keep it under three minutes." }, 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) return json({ error: "That recording is too long. Keep it under three minutes." }, 413);
  if (bytes.length < 1000) return json({ error: "That recording was empty. Try again and speak a little longer." }, 400);
  const wait = await retryAfter(env, LIMITS.voice, data.user.id);
  if (wait) return tooManyRequests(wait, "That's a lot of voice messages in an hour.");
  await recordAttempt(env, LIMITS.voice, data.user.id);

  // Names Whisper should spell right: the student's school, interests and the place they're from
  const profile = await loadProfile(env, data.user);
  const hint = speechHint(profile);
  const chatId = new URL(request.url).searchParams.get("chat");
  try {
    const { text, seconds } = await transcribe(env, bytes, { hint, meta: { userId: data.user.id, chatId, purpose: "voice" } });
    if (!text) return json({ error: "I couldn't hear any words. Try again a little closer to the microphone." }, 422);
    return json({ text, seconds });
  } catch {
    return json({ error: "Voice isn't available right now. Please type your message." }, 503);
  }
}
