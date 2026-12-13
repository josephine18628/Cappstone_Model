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

  function paperCard(paper, options) {
    options = options || {};
    var saved = options.saved || false;
    var badges = (paper.sourceLabels || []).map(function (s) { return el("span", { class: "src-badge", text: s }); });
    if (paper.isOpenAccess) badges.unshift(el("span", { class: "src-badge oa", text: "Open access" }));
    if (paper.hf && paper.hf.upvotes) badges.push(el("span", { class: "src-badge hf", text: "▲ " + paper.hf.upvotes }));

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
    var badges = [el("span", { class: "src-badge ds", text: d.sourceLabel || d.source })];
    if (d.license) badges.push(el("span", { class: "src-badge", text: d.license }));
    if (d.unit) badges.push(el("span", { class: "src-badge", text: d.unit }));
    var actions = [saveButton(d, options.saved || false), collectButton(d)];
    if (options.extraActions) actions = actions.concat(options.extraActions);
    return el("article", { class: "paper-card dataset-card" }, [
      el("div", { class: "kind-label", html: icon("database") + "Dataset" }),
      el("a", { class: "paper-title", href: datasetUrl(d.id), text: d.title }),
      datasetMeta(d) ? el("p", { class: "paper-meta", text: datasetMeta(d) }) : null,
      d.description ? el("p", { class: "paper-abstract", text: d.description }) : null,
      el("div", { class: "paper-foot" }, [el("div", { class: "badges" }, badges), el("div", { class: "card-actions" }, actions)]),
    ]);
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
