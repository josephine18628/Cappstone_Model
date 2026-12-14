import { test } from "node:test";
import assert from "node:assert/strict";
import { search, turn, resetTurns } from "../lib/papers/semanticscholar.js";

function withFetch(handler, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ at: Date.now(), url: String(url), headers: init.headers }); return handler(calls.length); };
  return fn(calls).finally(() => { globalThis.fetch = real; });
}
const page = () => new Response(JSON.stringify({ data: [{ paperId: "p1", title: "A paper", year: 2024, authors: [] }] }), { status: 200 });

test("Semantic Scholar: requests take turns instead of bouncing off the per-key limit", async () => withFetch(page, async (calls) => {
  resetTurns();
  const pace = { spacing: 120, maxWait: 2000 };
  await Promise.all(["a", "b", "c"].map((q) => search(q, 1, { SEMANTIC_SCHOLAR_API: "key" }, pace)));
  assert.equal(calls.length, 3);
  const gaps = calls.slice(1).map((c, i) => c.at - calls[i].at);
  assert.ok(gaps.every((g) => g >= 80), `spaced out: ${gaps}`);
  assert.equal(calls[0].headers["x-api-key"], "key");
}));

test("a 429 is retried once after a turn; a wait beyond the limit is skipped", async () => {
  await withFetch((n) => (n === 1 ? new Response("{}", { status: 429 }) : page()), async (calls) => {
    resetTurns();
    const found = await search("retry me", 1, {}, { spacing: 30, maxWait: 1000 });
    assert.equal(found.length, 1);
    assert.equal(calls.length, 2);
  });
  resetTurns();
  await turn({ spacing: 5000, maxWait: 10000 });
  await assert.rejects(turn({ spacing: 5000, maxWait: 1000 }), (e) => e.status === 429);
  resetTurns();
});
