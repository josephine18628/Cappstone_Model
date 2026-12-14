// Shared paper UI: result cards, save button, collection picker and citation export.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var icon = K.icon;

  // The user's library, loaded once per page and kept in sync as they save things
  var library = null;
  function loadLibrary(force) {
    if (!library || force) {
      library = K.api("/api/library").then(function (data) {
        data.saved = new Set(data.bookmarks.map(function (b) { return b.paper.id; }));
        return data;
      });
    }
    return library;
  }

  function paperUrl(id) {
    return "/paper?id=" + encodeURIComponent(id);
  }

  function authorsLine(authors, max) {
    authors = authors || [];
    max = max || 4;
    if (!authors.length) return "Unknown authors";
    return authors.slice(0, max).join(", ") + (authors.length > max ? " +" + (authors.length - max) + " more" : "");
  }

  function metaLine(paper) {
    var bits = [];
    if (paper.year) bits.push(String(paper.year));
    if (paper.venue) bits.push(paper.venue);
    if (paper.citations !== null && paper.citations !== undefined) bits.push(paper.citations.toLocaleString() + " citation" + (paper.citations === 1 ? "" : "s"));
    return bits.join(" · ");
  }

  function setSaveButton(button, saved) {
    button.classList.toggle("on", saved);
    button.setAttribute("aria-pressed", String(saved));
    button.innerHTML = icon("bookmark") + (saved ? "Saved" : "Save");
  }

  function saveButton(paper, saved) {
    var button = el("button", { class: "btn btn-ghost btn-sm save-btn", type: "button" });
    setSaveButton(button, saved);
    button.addEventListener("click", async function () {
      var wasSaved = button.classList.contains("on");
      button.disabled = true;
      try {
        if (wasSaved) await K.api("/api/library/bookmarks?id=" + encodeURIComponent(paper.id), { method: "DELETE" });
        else await K.api("/api/library/bookmarks", { method: "POST", body: { id: paper.id } });
        setSaveButton(button, !wasSaved);
        K.toast(wasSaved ? "Removed from your library" : "Saved to your library");
        loadLibrary(true);
        button.dispatchEvent(new CustomEvent("kowari:saved", { bubbles: true, detail: { id: paper.id, saved: !wasSaved } }));
      } catch (err) {
        K.toast(err.message);
      }
      button.disabled = false;
    });
    return button;
  }

  function collectButton(paper) {
    return el("button", {
      class: "btn btn-ghost btn-sm", type: "button", html: icon("folder") + "Collections",
      onclick: function () { openCollectionPicker(paper); },
    });
  }

  // A source badge, with the source's logo when it has one (Hugging Face, Kaggle, GitHub)
  var SOURCE_LOGOS = { huggingface: 1, kaggle: 1, github: 1 };
  function srcBadge(label, cls) {
    var key = window.KowariBrands && window.KowariBrands.which(label);
    var logo = key && SOURCE_LOGOS[key] ? K.brand(key, 12) : "";
    var b = el("span", { class: "src-badge" + (cls ? " " + cls : "") + (logo ? " has-logo" : "") });
    b.innerHTML = logo;
    b.append(document.createTextNode(label));
    return b;
  }

  function paperCard(paper, options) {
    options = options || {};
    var saved = options.saved || false;
    var badges = (paper.sourceLabels || []).map(function (s) { return srcBadge(s); });
    if (paper.isOpenAccess) badges.unshift(el("span", { class: "src-badge oa", text: "Open access" }));
    if (paper.hf && paper.hf.upvotes) badges.push(srcBadge("▲ " + paper.hf.upvotes + " on Hugging Face", "hf"));

    var actions = [saveButton(paper, saved), collectButton(paper)];
    if (options.extraActions) actions = actions.concat(options.extraActions);

    return el("article", { class: "paper-card" }, [
      el("a", { class: "paper-title", href: paperUrl(paper.id), text: paper.title }),
      el("p", { class: "paper-authors", text: authorsLine(paper.authors) }),
      metaLine(paper) ? el("p", { class: "paper-meta", text: metaLine(paper) }) : null,
      paper.abstract ? el("p", { class: "paper-abstract", text: paper.abstract }) : null,
      el("div", { class: "paper-foot" }, [el("div", { class: "badges" }, badges), el("div", { class: "card-actions" }, actions)]),
    ]);
  }

  function formatBytes(n) {
    if (!n && n !== 0) return "";
    var units = ["B", "KB", "MB", "GB", "TB"];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + " " + units[i];
  }

  function datasetUrl(id) {
    return "/dataset?id=" + encodeURIComponent(id);
  }

  function datasetMeta(d) {
    var bits = [];
    if (d.publisher) bits.push(d.publisher);
    if (d.year) bits.push(String(d.year));
    if (d.size) bits.push(formatBytes(d.size));
    if (d.downloads) bits.push(d.downloads.toLocaleString() + " downloads");
    return bits.join(" · ");
  }

  function datasetCard(d, options) {
    options = options || {};
    var badges = [srcBadge(d.sourceLabel || d.source, "ds")];
    if (d.license) badges.push(el("span", { class: "src-badge", text: d.license }));
    if (d.unit) badges.push(el("span", { class: "src-badge", text: d.unit }));
    var actions = [saveButton(d, options.saved || false), collectButton(d)];
    if (options.extraActions) actions = actions.concat(options.extraActions);
    return el("article", { class: "paper-card dataset-card" }, [
      el("div", { class: "kind-label", html: icon("database") + "Dataset" }),
      el("a", { class: "paper-title", href: datasetUrl(d.id), text: d.title }),
      datasetMeta(d) ? el("p", { class: "paper-meta", text: datasetMeta(d) }) : null,
      d.description ? el("p", { class: "paper-abstract", text: d.description }) : null,
      d.source === "ghana" && d.preview ? glimpse(d) : null,
      el("div", { class: "paper-foot" }, [el("div", { class: "badges" }, badges), el("div", { class: "card-actions" }, actions)]),
    ]);
  }

  // A first look at a Ghana Open Data table in the search results: the trend, or the largest items
  function glimpse(d) {
    var box = el("a", { class: "ds-glimpse", href: datasetUrl(d.id), "aria-label": "Chart of " + d.title });
    fetch("/data/ghana/" + encodeURIComponent(d.key || d.id.split(":")[1]) + ".json").then(function (r) { return r.ok ? r.json() : null; }).then(function (data) {
      var t = data && data.tables[0];
      if (!t) { box.remove(); return; }
      var labelAt = t.columns.findIndex(function (c) { return !c.numeric; });
      var nums = t.columns.map(function (c, i) { return c.numeric ? i : -1; }).filter(function (i) { return i >= 0; });
      var fmt = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
      var pts = null, caption = "";
      if (t.shape === "years-across") {
        var years = nums.filter(function (i) { return t.columns[i].year; });
        var row = t.rows.filter(function (r) { return years.filter(function (i) { return r[i] !== null; }).length >= 2; })[0];
        if (row) { var by = {}; years.forEach(function (i) { if (row[i] !== null) by[t.columns[i].year] = row[i]; }); pts = Object.keys(by).map(Number).sort().map(function (y) { return [y, by[y]]; }); caption = row[labelAt] || ""; }
      } else if (t.shape === "years-down") {
        pts = t.rows.map(function (r) { return [Number(String(r[labelAt]).slice(0, 4)), r[nums[0]]]; }).filter(function (p) { return Number.isFinite(p[0]) && p[1] !== null; });
        caption = t.columns[nums[0]].name;
      }
      if (pts && pts.length >= 2) {
        var x0 = pts[0][0], x1 = pts[pts.length - 1][0], ys = pts.map(function (p) { return p[1]; }), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        var X = function (x) { return 2 + ((x - x0) / ((x1 - x0) || 1)) * 156; }, Y = function (y) { return 34 - ((y - y0) / ((y1 - y0) || 1)) * 30; };
        box.innerHTML = '<svg viewBox="0 0 160 38" class="ds-spark" aria-hidden="true"><path d="' + pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" ") + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        box.append(el("span", { class: "ds-glimpse-text" }, [el("b", { text: String(caption).slice(0, 60) }), el("span", { class: "muted small", text: x0 + "–" + x1 + " · " + fmt.format(pts[pts.length - 1][1]) + " in " + x1 })]));
        return;
      }
      // Categories: the four largest
      var col = nums[0];
      var top = t.rows.filter(function (r) { return r[col] !== null && r[labelAt] && !/^\s*(grand\s+)?total\b/i.test(r[labelAt]); }).sort(function (a, b) { return b[col] - a[col]; }).slice(0, 4);
      if (!top.length) { box.remove(); return; }
      var max = Math.abs(top[0][col]) || 1;
      box.append(el("span", { class: "ds-glimpse-bars" }, top.map(function (r) {
        return el("span", { class: "ds-gbar" }, [el("span", { class: "ds-gbar-label", text: r[labelAt] }), el("span", { class: "ds-gbar-track" }, [el("i", { style: "width:" + Math.max(2, Math.abs(r[col]) / max * 100).toFixed(0) + "%" })]), el("span", { class: "ds-gbar-value", text: fmt.format(r[col]) })]);
      })), el("span", { class: "muted small ds-glimpse-col", text: t.columns[col].name }));
    }).catch(function () { box.remove(); });
    return box;
  }

  // Library items can be papers or datasets
  function itemCard(item, options) {
    return item.kind === "dataset" ? datasetCard(item, options) : paperCard(item, options);
  }

  // Modal to put a paper into collections (creating them as needed)
  function openCollectionPicker(paper) {
    var overlay = el("div", { class: "modal-backdrop" });
    var list = el("div", { class: "picker-list" }, [el("p", { class: "muted", text: "Loading collections…" })]);
    var nameInput = el("input", { type: "text", placeholder: "New collection name", maxlength: "80", "aria-label": "New collection name" });
    var close = function () { overlay.remove(); document.removeEventListener("keydown", onKey); };
    var onKey = function (event) { if (event.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);

    var dialog = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": "Add to collections" }, [
      el("div", { class: "modal-head" }, [
        el("div", {}, [el("h2", { text: "Add to collections" }), el("p", { class: "muted", text: paper.title })]),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: icon("x"), onclick: close }),
      ]),
      list,
      el("form", { class: "picker-new", onsubmit: async function (event) {
        event.preventDefault();
        var name = nameInput.value.trim();
        if (!name) return nameInput.focus();
        try {
          var created = await K.api("/api/library/collections", { method: "POST", body: { name: name } });
          await K.api("/api/library/collections/" + created.collection.id + "/papers", { method: "POST", body: { id: paper.id } });
          nameInput.value = "";
          K.toast("Added to " + created.collection.name);
          await render(true);
          document.dispatchEvent(new CustomEvent("kowari:library-changed"));
        } catch (err) {
          K.toast(err.message);
        }
      } }, [el("span", { class: "input" }, [nameInput]), el("button", { class: "btn btn-primary btn-sm", type: "submit", html: icon("plus") + "Create" })]),
    ]);
    overlay.appendChild(dialog);
    overlay.addEventListener("click", function (event) { if (event.target === overlay) close(); });
    document.body.appendChild(overlay);

    async function render(force) {
      var data = await loadLibrary(force);
      var bookmark = data.bookmarks.find(function (b) { return b.paper.id === paper.id; });
      var inside = new Set(bookmark ? bookmark.collections : []);
      list.replaceChildren();
      if (!data.collections.length) list.appendChild(el("p", { class: "muted", text: "No collections yet. Create one below." }));
      data.collections.forEach(function (c) {
        var box = el("input", { type: "checkbox", checked: inside.has(c.id) });
        box.addEventListener("change", async function () {
          box.disabled = true;
          try {
            if (box.checked) await K.api("/api/library/collections/" + c.id + "/papers", { method: "POST", body: { id: paper.id } });
            else await K.api("/api/library/collections/" + c.id + "/papers?paperId=" + encodeURIComponent(paper.id), { method: "DELETE" });
            K.toast((box.checked ? "Added to " : "Removed from ") + c.name);
            loadLibrary(true);
            document.dispatchEvent(new CustomEvent("kowari:library-changed"));
          } catch (err) {
            box.checked = !box.checked;
            K.toast(err.message);
          }
          box.disabled = false;
        });
        list.appendChild(el("label", { class: "check picker-row" }, [box, el("span", { text: c.name }), el("span", { class: "muted", text: String(c.count) })]));
      });
    }
    render(false).catch(function (err) { list.replaceChildren(el("p", { class: "muted", text: err.message })); });
    nameInput.focus();
  }

  function bibtex(paper) {
    var firstAuthor = (paper.authors && paper.authors[0]) || "unknown";
    var key = (firstAuthor.split(/\s+/).pop() + (paper.year || "") + (paper.title || "").split(/\s+/)[0]).toLowerCase().replace(/[^a-z0-9]/g, "");
    var fields = [
      ["title", paper.title],
      ["author", (paper.authors || []).join(" and ")],
      ["year", paper.year],
      ["journal", paper.arxivId && (!paper.venue || paper.venue === "arXiv") ? "arXiv preprint arXiv:" + paper.arxivId : paper.venue],
      ["doi", paper.doi],
      ["eprint", paper.arxivId],
      ["url", paper.url],
    ].filter(function (f) { return f[1]; });
    var type = paper.arxivId && (!paper.venue || paper.venue === "arXiv") ? "misc" : "article";
    return "@" + type + "{" + key + ",\n" + fields.map(function (f) { return "  " + f[0] + " = {" + String(f[1]).replace(/[{}]/g, "") + "}"; }).join(",\n") + "\n}";
  }

  K.papers = {
    glimpse: glimpse,
    loadLibrary: loadLibrary,
    paperCard: paperCard,
    paperUrl: paperUrl,
    authorsLine: authorsLine,
    metaLine: metaLine,
    saveButton: saveButton,
    setSaveButton: setSaveButton,
    collectButton: collectButton,
    openCollectionPicker: openCollectionPicker,
    bibtex: bibtex,
    datasetCard: datasetCard,
    datasetUrl: datasetUrl,
    datasetMeta: datasetMeta,
    itemCard: itemCard,
    formatBytes: formatBytes,
  };
})();
