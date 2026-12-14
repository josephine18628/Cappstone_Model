// Research: search every source, or show Hugging Face trending papers when there's no query.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var form = document.querySelector(".big-search");
  var input = form.querySelector("input");
  var chips = document.querySelector(".chips");
  var statusLine = document.querySelector(".source-status");
  var results = document.querySelector(".results");

  var SOURCES = [
    ["arxiv", "arXiv"], ["openalex", "OpenAlex"], ["crossref", "Crossref"],
    ["europepmc", "Europe PMC"], ["huggingface", "Hugging Face"], ["semanticscholar", "Semantic Scholar"], ["core", "CORE"],
  ];
  var params = new URLSearchParams(location.search);
  var selected = new Set((params.get("sources") || "").split(",").filter(Boolean));

  function renderChips() {
    chips.replaceChildren();
    var all = el("button", { type: "button", class: "chip" + (selected.size ? "" : " on"), text: "All sources", "aria-pressed": String(!selected.size) });
    all.addEventListener("click", function () { selected.clear(); renderChips(); if (input.value.trim()) run(); });
    chips.appendChild(all);
    SOURCES.forEach(function (s) {
      var on = selected.has(s[0]);
      var chip = el("button", { type: "button", class: "chip" + (on ? " on" : ""), text: s[1], "aria-pressed": String(on) });
      // Sources with a logo show it (Hugging Face, Kaggle)

      var chipMark = window.KowariBrands && window.KowariBrands.which(s[1]);

      if (chipMark && ["huggingface", "kaggle", "github"].indexOf(chipMark) > -1) { chip.classList.add("has-logo"); chip.insertAdjacentHTML("afterbegin", K.brand(chipMark, 13)); }
      chip.addEventListener("click", function () {
        if (on) selected.delete(s[0]); else selected.add(s[0]);
        renderChips();
        if (input.value.trim()) run();
      });
      chips.appendChild(chip);
    });
  }

  function skeleton() {
    results.replaceChildren();
    for (var i = 0; i < 4; i++) results.appendChild(el("div", { class: "paper-card skeleton" }, [el("span"), el("span"), el("span")]));
  }

  function describeStatus(status, labels) {
    var parts = Object.keys(status).map(function (key) {
      var s = status[key];
      var name = labels[key] || key;
      if (s.ok) return name + " " + s.count;
      return name + (s.error === "busy" ? " (busy, try later)" : s.error === "slow" ? " (too slow, skipped)" : " (unavailable)");
    });
    return parts.join(" · ");
  }

  async function renderList(list, emptyText) {
    var lib = await K.papers.loadLibrary().catch(function () { return { saved: new Set() }; });
    results.replaceChildren();
    if (!list.length) {
      results.appendChild(el("div", { class: "empty" }, [el("b", { text: "No papers found" }), emptyText]));
      return;
    }
    list.forEach(function (paper) {
      results.appendChild(K.papers.paperCard(paper, { saved: lib.saved.has(paper.id) }));
    });
  }

  // Europe PMC, Semantic Scholar and CORE are often slow, so their results are merged in when they arrive
  var SLOW = ["europepmc", "semanticscholar", "core"];
  var requestId = 0;
  var shown = [];
  var statusParts = {};
  var labels = {};

  function updateStatus(pending) {
    var text = shown.length + " papers · " + describeStatus(statusParts, labels);
    statusLine.textContent = pending ? text + " · waiting for " + pending + "…" : text;
  }

  function mergeSlow(list) {
    var byId = {};
    shown.forEach(function (p) { byId[p.id] = p; });
    var added = [];
    list.forEach(function (p) {
      var existing = byId[p.id];
      if (existing) {
        (p.sourceLabels || []).forEach(function (l) { if (existing.sourceLabels.indexOf(l) === -1) existing.sourceLabels.push(l); });
        if (!existing.abstract && p.abstract) existing.abstract = p.abstract;
      } else {
        added.push(p);
      }
    });
    shown = shown.concat(added);
  }

  async function run() {
    var q = input.value.trim();
    var mine = ++requestId;
    var next = new URLSearchParams();
    if (q) next.set("q", q);
    if (selected.size) next.set("sources", Array.from(selected).join(","));
    history.replaceState(null, "", "/research" + (next.toString() ? "?" + next : ""));

    if (!q) return trending();
    skeleton();
    statusLine.textContent = "Searching…";
    shown = [];
    statusParts = {};

    var wanted = selected.size ? Array.from(selected) : SOURCES.map(function (s) { return s[0]; });
    var fast = wanted.filter(function (s) { return SLOW.indexOf(s) === -1; });
    var slow = wanted.filter(function (s) { return SLOW.indexOf(s) !== -1; });
    var query = function (list) { return K.api("/api/papers/search?" + new URLSearchParams({ q: q, sources: list.join(",") })); };
    var slowNames = slow.map(function (s) { return SOURCES.find(function (x) { return x[0] === s; })[1]; }).join(" and ");

    var slowRequest = slow.length ? query(slow) : null;
    try {
      if (fast.length) {
        var data = await query(fast);
        if (mine !== requestId) return;
        labels = data.labels;
        Object.assign(statusParts, data.status);
        shown = data.results;
        updateStatus(slowRequest ? slowNames : "");
        await renderList(shown, "Try different words, or check the spelling.");
      }
      if (slowRequest) {
        var more = await slowRequest.catch(function () { return { results: [], status: {} }; });
        if (mine !== requestId) return;
        labels = more.labels || labels;
        Object.assign(statusParts, more.status);
        mergeSlow(more.results);
        updateStatus("");
        await renderList(shown, "Try different words, or check the spelling.");
      }
    } catch (err) {
      if (mine !== requestId) return;
      statusLine.textContent = "";
      results.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Search failed" }), err.message]));
    }
  }

  async function trending() {
    skeleton();
    statusLine.textContent = "Trending today on Hugging Face Papers";
    try {
      var data = await K.api("/api/papers/trending");
      await renderList(data.results, "Search for a topic to get started.");
    } catch (err) {
      results.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Search for a topic to get started" }), "Trending papers are unavailable right now."]));
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    run();
  });

  input.value = params.get("q") || "";
  renderChips();
  // Fetch the library alongside the results instead of after them
  K.papers.loadLibrary().catch(function () {});
  run();
})();
