import { test } from "node:test";
import assert from "node:assert/strict";
import { transcribe, SPEECH_MODEL } from "../lib/ai.js";

test("transcribe sends base64 audio with a vocabulary hint and records the cost per minute", async () => {
  const runs = [];
  const recorded = [];
  const env = {
    AI: { run: async (model, body) => (runs.push({ model, body }), { text: " I want to help children in Kumasi. ", transcription_info: { duration: 120 } }) },
    DB: { prepare: () => ({ bind: (...a) => ({ run: async () => recorded.push(a) }) }) },
  };
  const out = await transcribe(env, new Uint8Array([1, 2, 3, 4]), { hint: "Ashesi University. Ghana.", meta: { userId: "u1", chatId: "c1" } });
  assert.deepEqual(out, { text: "I want to help children in Kumasi.", seconds: 120 });
  assert.equal(runs[0].model, SPEECH_MODEL);
  assert.equal(runs[0].body.audio, "AQIDBA==");
  assert.equal(runs[0].body.initial_prompt, "Ashesi University. Ghana.");
  assert.equal(runs[0].body.vad_filter, true);
  assert.equal(recorded[0][2], "voice");
  assert.equal(Math.round(recorded[0][4] * 1e6), 1026, "2 minutes at $0.000513 a minute");
});

import { speechHint } from "../functions/api/voice/transcribe.js";

test("the speech hint is a natural sentence naming the student's local places and languages", () => {
  assert.equal(
    speechHint({ school: { name: "Ashesi University", country: "Ghana" }, programme: "B.Sc. Computer Science", interests: ["edtech", "speech"] }),
    "A student at Ashesi University in Ghana describes a capstone project idea, mentioning places like Accra, Kumasi and Tamale and languages like Twi, Fante, Ewe, Ga and Dagbani. They study B.Sc. Computer Science. They're interested in edtech, speech.",
  );
  assert.equal(speechHint({}), "A student describes a capstone project idea.");
});
