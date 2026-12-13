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

  // World Bank: chart + table for a chosen country or region
  function worldbankData(d) {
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
        note.textContent = name + ": " + res.points.length + " yearly values from " + res.points[0][0] + " to " + latest[0] + ". Source: World Bank Data360.";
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
      select.value = "WLD";
      load("WLD");
    });
    select.addEventListener("change", function () { load(select.value); });

    return section("Data", [
      el("div", { class: "data-controls" }, [el("label", { class: "data-select" }, [el("span", { class: "muted", text: "Show" }), select]), el("span", { class: "muted", text: d.unit || "" })]),
      chartBox,
      note,
      tableBox,
    ]);
  }

  function filesSection(d) {
    if (!d.files || !d.files.length) return null;
    var rows = d.files.map(function (f) {
      return el("a", { class: "file-row", href: f.url, target: "_blank", rel: "noopener noreferrer" }, [
        el("span", { html: icon("doc") }), el("span", { class: "file-name", text: f.name }), el("span", { class: "muted", text: K.papers.formatBytes(f.size) }), el("span", { html: icon("download") }),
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

    var badges = [el("span", { class: "src-badge ds", text: d.sourceLabel })];
    if (d.license) badges.push(el("span", { class: "src-badge", text: d.license }));
    (d.formats || []).forEach(function (f) { badges.push(el("span", { class: "src-badge", text: f })); });

    var actions = [
      el("a", { class: "btn btn-accent btn-sm", href: d.url, target: "_blank", rel: "noopener noreferrer", html: icon("link") + "Open on " + d.sourceLabel }),
      d.sourcePage ? el("a", { class: "btn btn-ghost btn-sm", href: d.sourcePage, target: "_blank", rel: "noopener noreferrer", html: icon("link") + "Agency page" }) : null,
      d.links && d.links.csv ? el("a", { class: "btn btn-ghost btn-sm", href: d.links.csv, target: "_blank", rel: "noopener noreferrer", html: icon("download") + "CSV" }) : null,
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
      d.source === "worldbank" ? worldbankData(d) : null,
      section("Description", [d.description ? el("p", { class: "abstract-text pre", text: d.description }) : el("p", { class: "muted", text: "The source gives no description." })]),
      d.methodology ? section("Methodology", [el("p", { class: "abstract-text pre", text: d.methodology })]) : null,
      d.limitation ? section("Limitations", [el("p", { class: "abstract-text pre", text: d.limitation })]) : null,
      filesSection(d),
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
