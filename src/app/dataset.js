// Dataset page: description, files, licence and citation; World Bank indicators also get a chart by country.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var icon = K.icon;
  var main = document.querySelector(".paper-main");
  var side = document.querySelector(".paper-side");
  var id = new URLSearchParams(location.search).get("id") || "";

  function section(title, children, extraClass) {
    return el("section", { class: "paper-section" + (extraClass ? " " + extraClass : "") }, [el("h2", { text: title })].concat(children));
  }
  function sideCard(title, iconName, children) {
    return el("section", { class: "side-card" }, [el("h3", { html: icon(iconName) }, [title])].concat(children));
  }
  function external(href, text, className) {
    return el("a", { href: href, text: text, target: "_blank", rel: "noopener noreferrer", class: className || null });
  }
  function row(label, value, href) {
    if (!value) return null;
    return el("div", { class: "side-row" }, [label, href ? external(href, value, "muted") : el("span", { class: "muted", text: value })]);
  }

  function citation(d) {
    var who = d.publisher || d.sourceLabel;
    var link = d.doi ? "https://doi.org/" + d.doi : d.url;
    return who + " (" + (d.year || "n.d.") + "). " + d.title + " [Data set]. " + d.sourceLabel + ". " + link;
  }

  // World Bank and IMF indicators: chart + table for a chosen country or region
  function seriesData(d) {
    var SOURCE = d.source === "imf" ? "IMF World Economic Outlook" : "World Bank Data360";
    var select = el("select", { "aria-label": "Country or region" });
    var chartBox = el("div", { class: "chart-box" }, [el("p", { class: "muted loading-line", text: "Loading values…" })]);
    var tableBox = el("details", { class: "data-table" });
    var note = el("p", { class: "hint" });

    function load(area) {
      chartBox.replaceChildren(el("p", { class: "muted loading-line", text: "Loading values…" }));
      tableBox.replaceChildren();
      K.api("/api/datasets/series?id=" + encodeURIComponent(d.id) + "&area=" + encodeURIComponent(area)).then(function (res) {
        var name = select.selectedOptions[0] ? select.selectedOptions[0].textContent : area;
        if (!res.points.length) {
          chartBox.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "No values for " + name }), "Try another country or region."]));
          note.textContent = "";
          return;
        }
        K.lineChart(chartBox, res.points, { label: d.title + ", " + name, unit: d.unit });
        var latest = res.points[res.points.length - 1];
        note.textContent = name + ": " + res.points.length + " yearly values from " + res.points[0][0] + " to " + latest[0] + ". Source: " + SOURCE + ".";
        var rows = res.points.slice().reverse().map(function (p) {
          return el("tr", {}, [el("td", { text: String(p[0]) }), el("td", { text: p[1].toLocaleString(undefined, { maximumFractionDigits: 2 }) })]);
        });
        tableBox.replaceChildren(
          el("summary", { text: "View as table" }),
          el("table", {}, [el("thead", {}, [el("tr", {}, [el("th", { text: "Year" }), el("th", { text: d.unit || "Value" })])]), el("tbody", {}, rows)])
        );
      }).catch(function (err) {
        chartBox.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load the values" }), err.message]));
      });
    }

    K.api("/api/datasets/areas").then(function (res) {
      var countries = el("optgroup", { label: "Countries" });
      var regions = el("optgroup", { label: "Regions and income groups" });
      res.areas.forEach(function (a) {
        var opt = el("option", { value: a.id, text: a.name });
        if (a.id === "WLD") select.prepend(opt);
        else (a.aggregate ? regions : countries).append(opt);
      });
      select.append(countries, regions);
      // Start with the student's own country (from their school) when there are figures for it
      K.user.then(function (u) {
        var mine = u && u.country && res.areas.filter(function (a) { return a.iso2 === u.country && !a.aggregate; })[0];
        select.value = mine ? mine.id : "WLD";
        load(select.value);
      });
    });
    select.addEventListener("change", function () { load(select.value); });

    return section("Data", [
      el("div", { class: "data-controls" }, [el("label", { class: "data-select" }, [el("span", { class: "muted", text: "Show" }), select]), el("span", { class: "muted", text: d.unit || "" })]),
      chartBox,
      note,
      tableBox,
    ]);
  }

  // Ghana Open Data: Kowari keeps each CSV as a clean table (scripts/ghana-catalog.mjs), so it can be charted
  // here before anyone downloads it. Line charts for figures over years, bars for categories.
  function tableData(d) {
    var box = el("div", {}, [el("p", { class: "muted loading-line", text: "Loading the data…" })]);
    fetch("/data/ghana/" + encodeURIComponent(d.key || d.id.split(":")[1]) + ".json").then(function (r) { if (!r.ok) throw new Error("No preview"); return r.json(); }).then(function (data) {
      var tables = data.tables;
      var current = 0;
      var fileSelect = tables.length > 1 ? el("select", { "aria-label": "File" }, tables.map(function (t, i) { return el("option", { value: String(i), text: t.name }); })) : null;
      var body = el("div", { class: "td-body" });
      if (fileSelect) fileSelect.addEventListener("change", function () { current = Number(fileSelect.value); draw(); });

      function draw() {
        var t = tables[current];
        var values = t.columns.map(function (c, i) { return c.numeric ? i : -1; }).filter(function (i) { return i >= 0; });
        var labelAt = t.columns.findIndex(function (c) { return !c.numeric; });
        var label = function (r) { return labelAt >= 0 ? String(r[labelAt] || "") : ""; };
        var chart = el("div", { class: "chart-box" });
        var pick = el("select", { "aria-label": "What to show" });
        var options, render;
        if (t.shape === "years-across") {
          // Each row is a series over the year columns
          var yearCols = values.filter(function (i) { return t.columns[i].year; });
          var rows = t.rows.filter(function (r) { return label(r) && yearCols.filter(function (i) { return r[i] !== null; }).length >= 2; });
          options = rows.map(function (r, i) { return [String(i), label(r)]; });
          render = function (v) {
            var r = rows[Number(v)];
            // Several columns for one year ("2011 Proj.", "2011 Revised"): keep the last
            var byYear = {};
            yearCols.forEach(function (i) { if (r[i] !== null) byYear[t.columns[i].year] = r[i]; });
            K.lineChart(chart, Object.keys(byYear).map(Number).sort().map(function (y) { return [y, byYear[y]]; }), { label: label(r) });
          };
        } else if (t.shape === "years-down") {
          options = values.map(function (i) { return [String(i), t.columns[i].name]; });
          render = function (v) {
            var i = Number(v);
            var pts = t.rows.map(function (r) { return [Number(String(r[labelAt]).slice(0, 4)), r[i]]; }).filter(function (p) { return Number.isFinite(p[0]) && p[1] !== null; });
            K.lineChart(chart, pts, { label: t.columns[i].name });
          };
        } else {
          options = values.map(function (i) { return [String(i), t.columns[i].name]; });
          render = function (v) { bars(chart, t, Number(v), label); };
        }
        if (!options.length) { body.replaceChildren(el("p", { class: "muted", text: "This file has no figures to chart." }), dataTable(t)); return; }
        options.forEach(function (o) { pick.append(el("option", { value: o[0], text: o[1].length > 70 ? o[1].slice(0, 70) + "…" : o[1] })); });
        pick.addEventListener("change", function () { render(pick.value); });
        body.replaceChildren.apply(body, [
          t.title && t.title !== d.title ? el("p", { class: "td-title", text: t.title }) : null,
          t.notes && t.notes.length ? el("p", { class: "muted small", text: t.notes.join(" · ") }) : null,
          el("div", { class: "data-controls" }, [el("label", { class: "data-select" }, [el("span", { class: "muted", text: t.shape === "years-across" ? "Row" : "Show" }), pick])]),
          chart,
          el("p", { class: "hint", text: t.rows.length + " rows" + (t.truncated ? " (the first " + t.rows.length + ")" : "") + " from " + t.name + ". Kowari tidied the layout for charting; check figures against the original file." }),
          dataTable(t),
        ].filter(Boolean));
        render(pick.value);
      }
      box.replaceChildren.apply(box, [fileSelect ? el("div", { class: "data-controls" }, [el("label", { class: "data-select" }, [el("span", { class: "muted", text: "File" }), fileSelect])]) : null, body].filter(Boolean));
      draw();
    }).catch(function () { box.remove(); });
    return section("Data", [box]);
  }

  // Horizontal bars for one column, biggest first (totals left out when there are parts to compare)
  function bars(container, t, col, label) {
    var rows = t.rows.filter(function (r) { return r[col] !== null && label(r); });
    var parts = rows.filter(function (r) { return !/^\s*(grand\s+)?total\b|^all\b/i.test(label(r)); });
    if (parts.length >= 2) rows = parts;
    rows = rows.slice().sort(function (a, b) { return b[col] - a[col]; });
    var shown = rows.slice(0, 15);
    var max = Math.max.apply(null, shown.map(function (r) { return Math.abs(r[col]); })) || 1;
    var fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, notation: max >= 1e7 ? "compact" : "standard" });
    container.classList.remove("chart");
    container.replaceChildren(el("div", { class: "td-bars", role: "list", "aria-label": t.columns[col].name }, shown.map(function (r) {
      return el("div", { class: "td-bar", role: "listitem" }, [
        el("span", { class: "td-bar-label", text: label(r), title: label(r) }),
        el("span", { class: "td-bar-track" }, [el("i", { style: "width:" + Math.max(1, (Math.abs(r[col]) / max) * 100).toFixed(1) + "%" + (r[col] < 0 ? ";background:var(--fu-negative)" : "") })]),
        el("span", { class: "td-bar-value", text: fmt.format(r[col]) }),
      ]);
    })));
    if (rows.length > 15) container.append(el("p", { class: "muted small", text: "The 15 largest of " + rows.length + ". All of them are in the table below." }));
  }

  function dataTable(t) {
    var fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    return el("details", { class: "data-table" }, [
      el("summary", { text: "View as table" }),
      el("div", { class: "td-scroll" }, [el("table", {}, [
        el("thead", {}, [el("tr", {}, t.columns.map(function (c) { return el("th", { text: c.name }); }))]),
        el("tbody", {}, t.rows.map(function (r) { return el("tr", {}, r.map(function (v, i) { return el("td", { class: t.columns[i].numeric ? "num" : "", text: v === null ? "" : t.columns[i].numeric ? fmt.format(v) : v }); })); })),
      ])]),
    ]);
  }

  // Open a CSV or Excel file in a new spreadsheet: the spreadsheet page fetches it through Kowari and imports
  // every row (the details travel in sessionStorage, not the address bar)
  async function openInSheet(d, file, button) {
    if (button) button.disabled = true;
    try {
      var title = String(file.name || d.title || "Dataset").replace(/\s*\((csv|tsv|xlsx|excel)\)\s*$/i, "").replace(/\.(csv|tsv|xlsx)$/i, "").slice(0, 200);
      var res = await K.api("/api/documents", { method: "POST", body: { template: "sheet", title: title } });
      sessionStorage.setItem("kowari-sheet-dataset-" + res.document.id, JSON.stringify({
        dataset: d.id, url: file.url, name: file.name, title: d.title, source: d.sourceLabel, publisher: d.publisher || "", license: d.license || "", page: d.url || "",
      }));
      location.href = "/sheet?id=" + encodeURIComponent(res.document.id);
    } catch (err) {
      K.toast(err.message || "The spreadsheet couldn't be created.");
      if (button) button.disabled = false;
    }
  }
  function sheetButton(d, file, label) {
    var b = el("button", { type: "button", class: "btn btn-ghost btn-sm sheet-open", title: "Open every row in Kowari's spreadsheet editor", html: '<span class="sheet-open-icon" aria-hidden="true"></span>' + (label || "Open in spreadsheet") });
    b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); openInSheet(d, file, b); });
    return b;
  }

  function filesSection(d, opens) {
    if (!d.files || !d.files.length) return null;
    var rows = d.files.map(function (f) {
      var open = K.can("sheets") && opens.filter(function (x) { return x.url === f.url; })[0];
      return el("div", { class: "file-row-wrap" }, [
        el("a", { class: "file-row", href: f.url, target: "_blank", rel: "noopener noreferrer" }, [
          el("span", { html: icon("doc") }), el("span", { class: "file-name", text: f.name }), el("span", { class: "muted", text: K.papers.formatBytes(f.size) }), el("span", { html: icon("download") }),
        ]),
        open ? sheetButton(d, open, "Open") : null,
      ]);
    });
    var hint = d.source === "kaggle" ? el("p", { class: "hint", text: "Kaggle downloads need a free Kaggle account; files open on Kaggle." }) : null;
    return section("Files (" + d.files.length + ")", [el("div", { class: "file-list" }, rows), hint]);
  }

  function render(data) {
    var d = data.dataset;
    document.title = d.title + " | Kowari";
    var saveBtn = K.papers.saveButton(d, data.saved);
    document.addEventListener("kowari:library-changed", function () { K.papers.setSaveButton(saveBtn, true); });

    var brandKey = window.KowariBrands && window.KowariBrands.which(d.sourceLabel);
    var mark = brandKey && ["huggingface", "kaggle", "github"].indexOf(brandKey) > -1 ? K.brand(brandKey, 12) : "";
    var srcBadgeEl = el("span", { class: "src-badge ds" + (mark ? " has-logo" : "") });
    srcBadgeEl.innerHTML = mark;
    srcBadgeEl.append(document.createTextNode(d.sourceLabel));
    var badges = [srcBadgeEl];
    if (d.license) badges.push(el("span", { class: "src-badge", text: d.license }));
    (d.formats || []).forEach(function (f) { badges.push(el("span", { class: "src-badge", text: f })); });

    var actions = [
      el("a", { class: "btn btn-accent btn-sm", href: d.url, target: "_blank", rel: "noopener noreferrer", html: (mark ? K.brand(brandKey) : icon("link")) + "Open on " + d.sourceLabel }),
      d.sourcePage ? el("a", { class: "btn btn-ghost btn-sm", href: d.sourcePage, target: "_blank", rel: "noopener noreferrer", html: icon("link") + "Agency page" }) : null,
      d.links && d.links.csv ? el("a", { class: "btn btn-ghost btn-sm", href: d.links.csv, target: "_blank", rel: "noopener noreferrer", html: icon("download") + "CSV" }) : null,
      K.can("sheets") && d.links && (data.sheetFiles || []).some(function (f) { return f.url === d.links.csv || f.url === d.links.excel; }) ? sheetButton(d, (data.sheetFiles || []).filter(function (f) { return f.url === d.links.csv; })[0] || (data.sheetFiles || [])[0]) : null,
      d.links && d.links.excel ? el("a", { class: "btn btn-ghost btn-sm", href: d.links.excel, target: "_blank", rel: "noopener noreferrer", html: icon("download") + "Excel" }) : null,
      saveBtn,
      K.papers.collectButton(d),
    ];

    main.removeAttribute("aria-busy");
    main.replaceChildren.apply(main, [
      el("a", { class: "back-link", href: "/datasets", html: icon("left") + "Datasets" }),
      el("div", { class: "kind-label", html: icon("database") + "Dataset" }),
      el("h1", { class: "paper-h1", text: d.title }),
      K.papers.datasetMeta(d) ? el("p", { class: "paper-meta", text: K.papers.datasetMeta(d) }) : null,
      el("div", { class: "badges" }, badges),
      el("div", { class: "paper-actions" }, actions.filter(Boolean)),
      d.hasSeries ? seriesData(d) : d.preview ? tableData(d) : null,
      section("Description", [d.description ? el("p", { class: "abstract-text pre", text: d.description }) : el("p", { class: "muted", text: "The source gives no description." })]),
      d.methodology ? section("Methodology", [el("p", { class: "abstract-text pre", text: d.methodology })]) : null,
      d.limitation ? section("Limitations", [el("p", { class: "abstract-text pre", text: d.limitation })]) : null,
      filesSection(d, data.sheetFiles || []),
    ].filter(Boolean));

    var cite = citation(d);
    var cards = [
      sideCard("About", "database", [
        row("Source", d.sourceLabel),
        row("Publisher", d.publisher),
        row("Database", d.database),
        row("Updated", d.date),
        row("Licence", d.license),
        row("Size", K.papers.formatBytes(d.size)),
        row("Frequency", d.periodicity),
        row("Downloads", d.downloads ? d.downloads.toLocaleString() : ""),
        row("DOI", d.doi, d.doi ? "https://doi.org/" + d.doi : null),
      ].filter(Boolean)),
    ];
    if (d.keywords && d.keywords.length) {
      cards.push(sideCard("Keywords", "flag", [el("div", { class: "tags" }, d.keywords.map(function (k) { return el("a", { class: "tag", href: "/datasets?q=" + encodeURIComponent(k), text: k }); }))]));
    }
    if (d.source !== "worldbank" && d.source !== "kaggle") {
      cards.push(sideCard("Related papers", "book", [el("a", { class: "side-more", href: "/research?q=" + encodeURIComponent(d.title), text: "Search papers about this dataset →" })]));
    }
    cards.push(sideCard("Cite this dataset", "quote", [
      el("p", { class: "bibtex", text: cite }),
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Copy citation", onclick: function () { navigator.clipboard.writeText(cite).then(function () { K.toast("Citation copied"); }); } }),
    ]));
    side.replaceChildren.apply(side, cards);
  }

  if (!id) {
    main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "No dataset selected" }), el("a", { href: "/datasets", text: "Search datasets" })]));
    return;
  }
  K.api("/api/datasets/dataset?id=" + encodeURIComponent(id)).then(render).catch(function (err) {
    main.removeAttribute("aria-busy");
    main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load this dataset" }), err.message]));
  });
})();
