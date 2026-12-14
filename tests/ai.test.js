import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJson, readResponse, costOf, chat, chatJson, MODELS } from "../lib/ai.js";

test("parseJson reads plain, fenced and wrapped JSON", () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJson('```json\n{"a": [1, 2]}\n```'), { a: [1, 2] });
  assert.deepEqual(parseJson('Sure! Here it is: {"reply": "Hi {there}", "n": 2} Hope that helps.'), { reply: "Hi {there}", n: 2 });
});

test("parseJson repairs trailing commas and smart quotes", () => {
  assert.deepEqual(parseJson('{"a": [1, 2,], "b": 3,}'), { a: [1, 2], b: 3 });
  assert.deepEqual(parseJson("{“a”: “b”}"), { a: "b" });
});

test("parseJson handles braces inside strings and escaped quotes", () => {
  assert.deepEqual(parseJson('x {"t": "a } b \\" c", "o": {"d": 1}} y'), { t: 'a } b " c', o: { d: 1 } });
});

test("parseJson returns null for nothing usable", () => {
  assert.equal(parseJson(""), null);
  assert.equal(parseJson("no json here"), null);
  assert.equal(parseJson('{"unterminated": '), null);
  assert.deepEqual(parseJson({ already: "object" }), { already: "object" });
});

test("readResponse normalises chat completions, Responses API and legacy shapes", () => {
  const cc = readResponse({ choices: [{ message: { content: "hello", tool_calls: [{ id: "c1", function: { name: "search_papers", arguments: '{"query":"x"}' } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
  assert.equal(cc.text, "hello");
  assert.deepEqual(cc.toolCalls, [{ id: "c1", name: "search_papers", arguments: '{"query":"x"}' }]);
  assert.equal(cc.usage.prompt_tokens, 10);

  const responses = readResponse({ output: [{ type: "reasoning" }, { type: "message", content: [{ text: '{"a":' }, { text: "1}" }] }, { type: "function_call", call_id: "f1", name: "finish", arguments: "{}" }] });
  assert.equal(responses.text, '{"a":1}');
  assert.equal(responses.toolCalls[0].name, "finish");

  assert.equal(readResponse({ response: "legacy" }).text, "legacy");
  assert.equal(readResponse("plain").text, "plain");
  assert.equal(readResponse(null).text, "");
});

test("costOf uses per-million-token prices", () => {
  const cost = costOf(MODELS.deep, { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 });
  assert.equal(Math.round(cost * 100) / 100, 1.1);
  assert.equal(costOf("unknown-model", { prompt_tokens: 100 }), 0);
});

test("chat sends model options and records usage", async () => {
  const sent = [];
  const recorded = [];
  const env = {
    AI: { run: async (model, body) => (sent.push({ model, body }), { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) },
    DB: { prepare: () => ({ bind: (...a) => ({ run: async () => recorded.push(a) }) }) },
  };
  const out = await chat(env, { model: MODELS.fast, messages: [{ role: "user", content: "hi" }], json: true, meta: { userId: "u", purpose: "test" } });
  assert.equal(out.text, '{"ok":true}');
  assert.deepEqual(sent[0].body.chat_template_kwargs, { enable_thinking: false });
  assert.deepEqual(sent[0].body.response_format, { type: "json_object" });
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0][2], "test");
});

test("chatJson retries with a correction, then falls back to another model", async () => {
  const models = [];
  let n = 0;
  const env = {
    AI: {
      run: async (model) => {
        models.push(model);
        n++;
        if (model === MODELS.fast) return { choices: [{ message: { content: "not json at all" } }] };
        return { choices: [{ message: { content: '{"answer": 42}' } }] };
      },
    },
  };
  const out = await chatJson(env, { model: MODELS.fast, messages: [{ role: "user", content: "q" }] });
  assert.deepEqual(out.json, { answer: 42 });
  assert.deepEqual(models, [MODELS.fast, MODELS.fast, MODELS.fallback]);
  assert.equal(n, 3);
});

test("chatJson rejects answers that fail validation", async () => {
  const env = { AI: { run: async () => ({ choices: [{ message: { content: '{"reply": ""}' } }] }) } };
  await assert.rejects(chatJson(env, { messages: [], validate: (v) => v.reply.length > 0, fallbacks: [] }));
});
