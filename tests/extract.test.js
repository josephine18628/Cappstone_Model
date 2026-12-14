import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionsFromHtml, sectionsFromJats, sectionsFromText, pickInsights, abstractSignals, classify, decodeEntities, readFullText } from "../lib/papers/extract.js";

const HTML = `<html><head><style>.x{}</style></head><body>
<h1 class="ltx_title">Towards Twi Speech Recognition</h1>
<h2>Abstract</h2><p>We release a corpus of read Twi speech.</p>
<h2>1 Introduction</h2><p>Twi is spoken by millions of people in Ghana and is under-resourced in speech technology research today.</p>
<h2>4 Results</h2><p>Our baseline reaches 31% word error rate on the test set, which is far from production quality systems.</p>
<h2>5 Limitations</h2><p>Our corpus contains only read speech from adult speakers in Accra, so it may not generalise to children or spontaneous speech.</p>
<h2>6 Conclusion and Future Work</h2><p>We presented the first open Twi corpus with baselines. In future work we plan to extend the corpus to code-switched Twi-English classroom speech. Mobile literacy applications remain an open problem.</p>
<h2>References</h2><p>[1] Some reference that should never be read as content at all.</p>
</body></html>`;

test("sectionsFromHtml splits at headings and strips markup", () => {
  const s = sectionsFromHtml(HTML);
  assert.deepEqual(s.map((x) => x.title).slice(0, 3), ["Towards Twi Speech Recognition", "Abstract", "1 Introduction"]);
  assert.match(s.find((x) => x.title.startsWith("5")).text, /only read speech/);
  assert.ok(!s.some((x) => x.text.includes("<p>")));
});

test("classify recognises the sections the agent needs", () => {
  assert.equal(classify("6 Conclusion and Future Work"), "next");
  assert.equal(classify("VI. CONCLUSIONS"), "conclusion");
  assert.equal(classify("5 Limitations"), "limitations");
  assert.equal(classify("Discussion"), "discussion");
  assert.equal(classify("References"), "stop");
  assert.equal(classify("Summary statistics of the data"), "other");
  assert.equal(classify("3.2 Methods"), "other");
});

test("pickInsights finds future work, limitations and stops at References", () => {
  const out = pickInsights(sectionsFromHtml(HTML));
  assert.match(out.futureWork, /code-switched Twi-English classroom speech/);
  assert.match(out.limitations, /only read speech/);
  assert.ok(!JSON.stringify(out).includes("never be read"));
});

test("pickInsights pulls future-work sentences out of a plain conclusion", () => {
  const out = pickInsights([
    { title: "Introduction", text: "x".repeat(100) },
    { title: "7. Conclusions", text: "We built a tutoring system for rural schools that works offline on low-cost phones. However, the evaluation was limited to a single district with a small sample of forty students. Future research should test the system across regions and languages. The approach could be extended to other subjects such as science." },
  ]);
  assert.match(out.conclusion, /tutoring system/);
  assert.match(out.futureWork, /Future research should test/);
  assert.match(out.futureWork, /could be extended/);
  assert.match(out.limitations, /single district/);
});

const JATS = `<article><front><article-meta><abstract><p>Mobile health tools for malaria in Ghana.</p></abstract></article-meta></front><body>
<sec><title>Background</title><p>Malaria remains a leading cause of child mortality across West Africa and many rural districts in Ghana.</p></sec>
<sec><title>Methods</title><p>We ran a cluster randomised trial in 40 community health compounds across two regions for one year.</p></sec>
<sec><title>Discussion</title><p>The app improved adherence. Further research is needed on use by community health workers with low literacy, which has not been studied.</p>
<sec><title>Strengths and limitations</title><p>The trial was limited to two regions and relied on self-reported adherence from caregivers.</p></sec></sec>
<sec><title>Conclusions</title><p>Text reminders improve adherence to malaria treatment in rural Ghana and are cheap to deploy at scale.</p></sec>
</body><back><ref-list><title>References</title><ref>Ref</ref></ref-list></back></article>`;

test("sectionsFromJats reads abstract and nested sections", () => {
  const s = sectionsFromJats(JATS);
  assert.equal(s[0].title, "Abstract");
  assert.ok(s.some((x) => x.title === "Strengths and limitations"));
  const out = pickInsights(s);
  assert.match(out.conclusion, /Text reminders/);
  assert.match(out.limitations, /two regions/);
  assert.match(out.futureWork, /low literacy/);
});

const TEXT = `Offline Tutoring in Rural Schools
Abstract
We present an offline tutor.
1. Introduction
Rural schools in Ghana have poor connectivity and few teachers per student in most of the districts.
2. Related Work
Previous systems assumed reliable internet connections and modern smartphones for every single learner.
5. Conclusion
Our tutor runs on low-cost phones without internet. It remains unclear whether gains persist over a full school year.
6. Future Work
We will explore teacher dashboards and support for Ewe and Dagbani alongside Twi.
References
[1] A reference.`;

test("sectionsFromText finds headings in CORE-style plain text", () => {
  const s = sectionsFromText(TEXT);
  assert.ok(s.some((x) => x.title === "5. Conclusion"));
  const out = pickInsights(s);
  assert.match(out.futureWork, /Ewe and Dagbani/);
  assert.match(out.conclusion, /low-cost phones/);
});

test("abstractSignals spots limitation and future-work sentences", () => {
  const out = abstractSignals("We propose a method for Twi ASR that improves accuracy substantially. However, our evaluation is limited to read speech from adults. Future work will address spontaneous speech in classrooms.");
  assert.match(out.futureWork, /Future work/);
  assert.match(out.limitations, /limited to read speech/);
  assert.deepEqual(abstractSignals(""), { futureWork: null, limitations: null });
});

test("decodeEntities handles named and numeric entities", () => {
  assert.equal(decodeEntities("a &amp; b &lt;c&gt; &#39;d&#39; &#x2014; &nbsp;"), "a & b <c> 'd' — " + " ");
});

test("readFullText tries sources in order and never throws", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes("arxiv.org/html")) return new Response("Not found", { status: 404 });
    if (url.includes("europepmc")) return new Response(JATS, { status: 200, headers: { "Content-Type": "application/xml" } });
    throw new Error("unexpected " + url);
  };
  try {
    const out = await readFullText({ fulltext: [{ kind: "html", url: "https://arxiv.org/html/1", label: "arXiv HTML" }, { kind: "jats", url: "https://www.ebi.ac.uk/europepmc/x", label: "Europe PMC full text" }, { kind: "pdf", url: "https://x/pdf" }] });
    assert.equal(out.source, "Europe PMC full text");
    assert.match(out.conclusion, /Text reminders/);
    globalThis.fetch = async () => { throw new Error("network down"); };
    assert.equal(await readFullText({ fulltext: [{ kind: "html", url: "https://arxiv.org/html/1" }] }), null);
    assert.equal(await readFullText({}), null);
  } finally {
    globalThis.fetch = realFetch;
  }
});
