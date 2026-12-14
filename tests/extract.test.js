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

import { sectionsFromFlatText, extractJpegs } from "../lib/papers/extract.js";
import { readFileSync } from "node:fs";

test("sectionsFromFlatText splits PDF text where headings run into paragraphs", () => {
  const text = "Abstract We study X.\n1 Introduction This paper does things for many people in Ghana and elsewhere.\nmore text here. 4 Results Our results are good. 5 Conclusion and Future WorkWe introduced FACTSCORE, a metric for long-form generation. In future work we will extend it to Twi and other languages across Africa. 6 Limitations Only English was studied in this paper and that is a clear limit for generalisation to other languages. References [1] A. Some ref.";
  const sections = sectionsFromFlatText(text);
  assert.deepEqual(sections.map((s) => s.title), ["Abstract", "1 Introduction", "4 Results", "5 Conclusion and Future Work", "6 Limitations", "References"]);
  const out = pickInsights(sections);
  assert.match(out.futureWork, /extend it to Twi/);
  assert.match(out.limitations, /Only English was studied/);
  assert.ok(!JSON.stringify(out).includes("Some ref"));
});

test("extractJpegs finds the page image inside a scanned PDF", () => {
  const bytes = new Uint8Array(readFileSync(new URL("./fixtures/scanned-page.pdf", import.meta.url)));
  const [jpeg] = extractJpegs(bytes);
  assert.ok(jpeg.length > 20000);
  assert.deepEqual([jpeg[0], jpeg[1], jpeg[jpeg.length - 2], jpeg[jpeg.length - 1]], [0xff, 0xd8, 0xff, 0xd9]);
  assert.equal(extractJpegs(new Uint8Array([1, 2, 3])).length, 0);
});

test("readFullText reads text PDFs through conversion and scanned PDFs through OCR", async () => {
  const realFetch = globalThis.fetch;
  const pdfBytes = new Uint8Array(readFileSync(new URL("./fixtures/scanned-page.pdf", import.meta.url)));
  globalThis.fetch = async () => new Response(pdfBytes, { status: 200, headers: { "Content-Type": "application/pdf" } });
  try {
    const paper = { fulltext: [{ kind: "pdf", url: "https://example.org/a.pdf", label: "PDF (example.org)" }] };
    const longText = `${"Intro words. ".repeat(300)}\n5 Conclusion\nWe built an offline tutor for rural schools that works on cheap phones and helped pupils read. In future work we will extend it to Ewe and Dagbani speakers in the north.\nReferences [1] X.`;
    const text = await readFullText(paper, { toMarkdown: async () => longText });
    assert.equal(text.source, "PDF (example.org)");
    assert.match(text.futureWork, /Ewe and Dagbani/);

    let ocrPages = 0;
    const scanned = await readFullText(paper, {
      toMarkdown: async () => "",
      ocrImages: async (jpegs) => { ocrPages = jpegs.length; return `Abstract\nWe study offline tutoring for many rural pupils across several districts in Ghana in this paper.\n5. Conclusion\nWe built an offline tutor for rural schools in Ghana that pupils used daily for a whole term.\n6. Future Work\nWe will extend it to Ewe and Dagbani speakers and to teachers' dashboards in later studies.\n7. Limitations\nThe study only covered one district with a small sample, so results may not generalise widely.`; },
    });
    assert.equal(ocrPages, 1);
    assert.equal(scanned.source, "PDF (example.org) (OCR, 1 pages)");
    assert.match(scanned.futureWork, /Ewe and Dagbani/);
    assert.match(scanned.limitations, /one district/);

    // Not a PDF (a login page, say): skipped without throwing
    globalThis.fetch = async () => new Response("<html>login</html>", { status: 200 });
    assert.equal(await readFullText(paper, { toMarkdown: async () => longText }), null);
  } finally {
    globalThis.fetch = realFetch;
  }
});
