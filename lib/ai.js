// Workers AI: one wrapper for every model Kowari uses. Normalises the different response shapes
// (chat completions, Responses API, legacy { response }), recovers JSON from imperfect output,
// retries once, and records token usage so costs stay visible.

// Open-weight models on Workers AI, chosen by measured speed, reliability and price (per million tokens):
// - GLM-4.7 Flash ($0.06 in / $0.40 out): ~1-2 s per turn with thinking off, dependable tool calls and JSON.
// - gpt-oss-120b ($0.35 / $0.75): the most precise at grounding ideas in evidence; used where quality matters most.
// - Gemma 4 26B ($0.10 / $0.30): fallback when a primary model errors or returns unusable output.
export const MODELS = {
  fast: "@cf/zai-org/glm-4.7-flash",
  deep: "@cf/openai/gpt-oss-120b",
  fallback: "@cf/google/gemma-4-26b-a4b-it",
};

const PRICES = {
  "@cf/zai-org/glm-4.7-flash": [0.0605, 0.4],
  "@cf/openai/gpt-oss-120b": [0.35, 0.75],
  "@cf/google/gemma-4-26b-a4b-it": [0.1, 0.3],
};

// Speech to text (Whisper large-v3 turbo on Workers AI): priced per audio minute
export const SPEECH_MODEL = "@cf/openai/whisper-large-v3-turbo";
const SPEECH_PRICE_PER_MINUTE = 0.000513;

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Returns { text, seconds }. `hint` primes the model with names and terms it should spell correctly.
export async function transcribe(env, bytes, { hint = "", meta = {} } = {}) {
  const result = await env.AI.run(SPEECH_MODEL, { audio: base64(bytes), vad_filter: true, ...(hint ? { initial_prompt: hint.slice(0, 600) } : {}) });
  const seconds = Number(result?.transcription_info?.duration) || 0;
  if (env.DB) {
    try {
      await env.DB.prepare("INSERT INTO ai_usage (user_id, chat_id, purpose, model, input_tokens, output_tokens, cost_usd, created_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?)")
        .bind(meta.userId || null, meta.chatId || null, meta.purpose || "voice", SPEECH_MODEL, (seconds / 60) * SPEECH_PRICE_PER_MINUTE, Date.now()).run();
    } catch {
      // usage records are for visibility only
    }
  }
  return { text: String(result?.text || "").trim(), seconds };
}

export function costOf(model, usage) {
  const [inp, out] = PRICES[model] || [0, 0];
  return ((usage?.prompt_tokens || 0) * inp + (usage?.completion_tokens || 0) * out) / 1e6;
}

// Per-model request options: GLM and Gemma think by default, which is slow for chat turns
function modelOptions(model, { thinking }) {
  if (model.includes("glm") || model.includes("gemma")) return { chat_template_kwargs: { enable_thinking: Boolean(thinking) } };
  if (model.includes("gpt-oss")) return { reasoning: { effort: thinking ? "medium" : "low" } };
  return {};
}

// The text and tool calls out of any of the response shapes Workers AI returns
export function readResponse(result) {
  if (!result) return { text: "", toolCalls: [] };
  if (typeof result === "string") return { text: result, toolCalls: [] };
  const choice = result.choices && result.choices[0];
  if (choice) {
    const m = choice.message || {};
    return {
      text: typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((c) => c.text || "").join("") : "",
      toolCalls: (m.tool_calls || []).map((t) => ({ id: t.id, name: t.function?.name, arguments: t.function?.arguments })),
      finish: choice.finish_reason,
      usage: result.usage,
    };
  }
  if (Array.isArray(result.output)) {
    let text = "";
    const toolCalls = [];
    for (const item of result.output) {
      if (item.type === "message") text += (item.content || []).map((c) => c.text || "").join("");
      if (item.type === "function_call") toolCalls.push({ id: item.call_id || item.id, name: item.name, arguments: item.arguments });
    }
    return { text, toolCalls, usage: result.usage };
  }
  return { text: typeof result.response === "string" ? result.response : result.response ? JSON.stringify(result.response) : "", toolCalls: result.tool_calls || [], usage: result.usage };
}

// Find and parse the JSON object in a model's text: tolerates code fences, prose around it,
// trailing commas and smart quotes. Returns null if nothing usable is there.
export function parseJson(text) {
  if (text && typeof text === "object") return text;
  if (typeof text !== "string" || !text.trim()) return null;
  let s = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const attempt = (candidate) => {
    try {
      return JSON.parse(candidate);
    } catch {
      try {
        return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1").replace(/[“”]/g, '"'));
      } catch {
        return undefined;
      }
    }
  };
  let value = attempt(s);
  if (value !== undefined) return value;
  // The outermost balanced object, ignoring braces inside strings
  const start = s.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      value = attempt(s.slice(start, i + 1));
      return value === undefined ? null : value;
    }
  }
  return null;
}

async function record(env, meta, model, usage) {
  if (!env.DB || !usage) return;
  try {
    await env.DB.prepare("INSERT INTO ai_usage (user_id, chat_id, purpose, model, input_tokens, output_tokens, cost_usd, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(meta.userId || null, meta.chatId || null, meta.purpose || null, model, usage.prompt_tokens || 0, usage.completion_tokens || 0, costOf(model, usage), Date.now())
      .run();
  } catch {
    // Usage records are for visibility only; never fail a request over them
  }
}

// One call. Returns { text, toolCalls, json?, model, usage }.
export async function chat(env, { model = MODELS.fast, messages, tools, json, schema, thinking = false, temperature = 0.6, maxTokens = 1500, meta = {} }) {
  const body = { messages, max_tokens: maxTokens, temperature, ...modelOptions(model, { thinking }) };
  if (tools && tools.length) body.tools = tools;
  if (schema) body.response_format = { type: "json_schema", json_schema: { name: schema.name || "output", schema: schema.schema, strict: false } };
  else if (json) body.response_format = { type: "json_object" };
  const result = await env.AI.run(model, body);
  const out = readResponse(result);
  await record(env, meta, model, out.usage);
  return { ...out, model };
}

// A JSON answer, with one corrective retry and a fallback model. Throws if nothing parses.
export async function chatJson(env, options) {
  const models = [options.model || MODELS.fast, ...(options.fallbacks || [MODELS.fallback])];
  let lastError = null;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const messages = attempt === 0 ? options.messages : [
          ...options.messages,
          { role: "user", content: "Your last answer was not valid JSON for the requested format. Reply again with ONLY the JSON object, no other text." },
        ];
        const out = await chat(env, { ...options, model, messages, json: !options.schema });
        const value = parseJson(out.text);
        if (value && (!options.validate || options.validate(value))) return { ...out, json: value };
        lastError = new Error("The model's answer wasn't in the expected format.");
      } catch (err) {
        lastError = err;
        break; // a model error (capacity, timeout): move on to the fallback model
      }
    }
  }
  throw lastError || new Error("The AI service didn't answer.");
}
