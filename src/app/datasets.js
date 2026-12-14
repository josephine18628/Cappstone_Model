// Datasets: search every data source; fast sources show first, slower ones merge in.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var form = document.querySelector(".big-search");
  var input = form.querySelector("input");
  var chips = document.querySelector(".chips");
  var statusLine = document.querySelector(".source-status");
  var results = document.querySelector(".results");

  var SOURCES = [
    ["worldbank", "World Bank"], ["imf", "IMF"], ["ghana", "Ghana Open Data"], ["kaggle", "Kaggle"], ["huggingface", "Hugging Face"], ["zenodo", "Zenodo"],
    ["dataverse", "Harvard Dataverse"], ["figshare", "Figshare"], ["datacite", "DataCite"], ["datagov", "Data.gov"],
  ];
  var SLOW = ["dataverse", "datacite", "huggingface", "datagov"];
  var EXAMPLES = ["malaria incidence", "inflation", "maternal mortality", "road accidents Ghana", "crop yields Africa", "mobile money adoption", "student performance"];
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

  function describe(status, labels) {
    return Object.keys(status).map(function (key) {
      var s = status[key];
      var name = labels[key] || key;
      if (s.ok) return name + " " + s.count;
      return name + (s.error === "busy" ? " (busy, try later)" : s.error === "slow" ? " (too slow, skipped)" : " (unavailable)");
    }).join(" · ");
  }

  var shown = [];
  var statusParts = {};
  var labels = {};

  async function render() {
    var lib = await K.papers.loadLibrary().catch(function () { return { saved: new Set() }; });
    results.replaceChildren();
    if (!shown.length) {
      results.appendChild(el("div", { class: "empty" }, [el("b", { text: "No datasets found" }), "Try broader words, or another source."]));
      return;
    }
    shown.forEach(function (d) { results.appendChild(K.papers.datasetCard(d, { saved: lib.saved.has(d.id) })); });
  }

  function showExamples() {
    statusLine.textContent = "";
    results.replaceChildren(el("div", { class: "empty" }, [
      el("b", { text: "Search for data for your project" }),
      "Indicators, survey data, benchmarks and research datasets. Try:",
      el("div", { class: "tags" }, EXAMPLES.map(function (q) {
        return el("button", { type: "button", class: "tag", text: q, onclick: function () { input.value = q; run(); } });
      })),
    ]));
  }

  var requestId = 0;
  async function run() {
    var q = input.value.trim();
    var mine = ++requestId;
    var next = new URLSearchParams();
    if (q) next.set("q", q);
    if (selected.size) next.set("sources", Array.from(selected).join(","));
    history.replaceState(null, "", "/datasets" + (next.toString() ? "?" + next : ""));
    if (!q) return showExamples();

    skeleton();
    statusLine.textContent = "Searching…";
    shown = [];
    statusParts = {};
    var wanted = selected.size ? Array.from(selected) : SOURCES.map(function (s) { return s[0]; });
    var fast = wanted.filter(function (s) { return SLOW.indexOf(s) === -1; });
    var slow = wanted.filter(function (s) { return SLOW.indexOf(s) !== -1; });
    var query = function (list) { return K.api("/api/datasets/search?" + new URLSearchParams({ q: q, sources: list.join(",") })); };
    var slowRequest = slow.length ? query(slow).catch(function () { return { results: [], status: {} }; }) : null;

    try {
      if (fast.length) {
        var data = await query(fast);
        if (mine !== requestId) return;
        labels = data.labels;
        Object.assign(statusParts, data.status);
        shown = data.results;
        statusLine.textContent = shown.length + " datasets · " + describe(statusParts, labels) + (slowRequest ? " · loading more…" : "");
        await render();
      }
      if (slowRequest) {
        var more = await slowRequest;
        if (mine !== requestId) return;
        labels = more.labels || labels;
        Object.assign(statusParts, more.status);
        var seen = new Set(shown.map(function (d) { return d.doi ? "doi:" + d.doi : d.id; }));
        shown = shown.concat(more.results.filter(function (d) { return !seen.has(d.doi ? "doi:" + d.doi : d.id); }));
        statusLine.textContent = shown.length + " datasets · " + describe(statusParts, labels);
        await render();
      }
    } catch (err) {
      if (mine !== requestId) return;
      statusLine.textContent = "";
      results.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Search failed" }), err.message]));
    }
  }

  form.addEventListener("submit", function (event) { event.preventDefault(); run(); });
  input.value = params.get("q") || "";
  renderChips();
  K.papers.loadLibrary().catch(function () {});
  run();
})();
