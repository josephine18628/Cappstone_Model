// Library: saved papers and collections.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var icon = K.icon;
  var nav = document.querySelector(".lib-collections");
  var head = document.querySelector(".lib-head");
  var results = document.querySelector(".results");
  var filter = document.querySelector(".lib-filter input");
  var newForm = document.querySelector(".lib-new");

  var data = { bookmarks: [], collections: [] };
  var kind = "all";
  var kinds = el("div", { class: "lib-kinds", role: "group", "aria-label": "Show" });
  document.querySelector(".lib-filter").after(kinds);

  // All / Papers / Datasets
  function renderKinds() {
    kinds.replaceChildren.apply(kinds, [["all", "All"], ["papers", "Papers"], ["datasets", "Datasets"]].map(function (k) {
      return el("button", { type: "button", class: "chip" + (kind === k[0] ? " on" : ""), "aria-pressed": String(kind === k[0]), text: k[1], onclick: function () { kind = k[0]; render(); } });
    }));
  }
  var active = new URLSearchParams(location.search).get("collection") || "all";

  function select(id) {
    active = id;
    history.replaceState(null, "", "/library" + (id === "all" ? "" : "?collection=" + encodeURIComponent(id)));
    render();
  }

  function renderNav() {
    var items = [{ id: "all", name: "All saved", count: data.bookmarks.length }].concat(data.collections);
    nav.replaceChildren.apply(nav, items.map(function (c) {
      return el("button", { type: "button", class: "lib-item" + (c.id === active ? " active" : ""), "aria-current": c.id === active ? "true" : null, onclick: function () { select(c.id); } }, [
        el("span", { html: icon(c.id === "all" ? "bookmark" : "folder") }), el("span", { class: "lib-name", text: c.name }), el("span", { class: "muted", text: String(c.count) }),
      ]);
    }));
  }

  function renderHead(collection) {
    head.replaceChildren();
    if (!collection) {
      head.append(el("h2", { text: "Everything saved" }));
      return;
    }
    var actions = el("div", { class: "card-actions" }, [
      el("button", { class: "btn btn-ghost btn-sm", type: "button", html: icon("edit") + "Rename", onclick: function () { editCollection(collection); } }),
      el("button", { class: "btn btn-ghost btn-sm danger", type: "button", html: icon("trash") + "Delete", onclick: function () { deleteCollection(collection); } }),
    ]);
    head.append(el("div", { class: "lib-title" }, [
      el("div", {}, [el("h2", { text: collection.name }), collection.description ? el("p", { class: "muted", text: collection.description }) : null]),
      actions,
    ]));
  }

  function editCollection(collection) {
    var nameInput = el("input", { type: "text", value: collection.name, maxlength: "80", "aria-label": "Collection name" });
    var descInput = el("input", { type: "text", value: collection.description || "", maxlength: "300", placeholder: "Description (optional)", "aria-label": "Description" });
    var formEl = el("form", { class: "lib-edit", onsubmit: async function (event) {
      event.preventDefault();
      try {
        await K.api("/api/library/collections/" + collection.id, { method: "PATCH", body: { name: nameInput.value, description: descInput.value } });
        K.toast("Collection updated");
        await load();
      } catch (err) { K.toast(err.message); }
    } }, [
      el("span", { class: "input" }, [nameInput]), el("span", { class: "input" }, [descInput]),
      el("div", { class: "card-actions" }, [el("button", { class: "btn btn-primary btn-sm", type: "submit", text: "Save" }), el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: render })]),
    ]);
    head.replaceChildren(formEl);
    nameInput.focus();
  }

  async function deleteCollection(collection) {
    // In-page confirmation instead of window.confirm
    var bar = el("div", { class: "confirm-bar" }, [
      el("span", { text: "Delete “" + collection.name + "”? The papers stay in your library." }),
      el("button", { class: "btn btn-sm danger-solid", type: "button", text: "Delete collection", onclick: async function () {
        try {
          await K.api("/api/library/collections/" + collection.id, { method: "DELETE" });
          K.toast("Collection deleted");
          active = "all";
          await load();
        } catch (err) { K.toast(err.message); }
      } }),
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: render }),
    ]);
    head.replaceChildren(bar);
  }

  function render() {
    var collection = data.collections.find(function (c) { return c.id === active; });
    if (active !== "all" && !collection) active = "all";
    renderNav();
    renderHead(collection);

    var q = filter.value.trim().toLowerCase();
    var list = data.bookmarks.filter(function (b) {
      if (collection && b.collections.indexOf(collection.id) === -1) return false;
      var isDataset = b.paper.kind === "dataset";
      if (kind === "papers" && isDataset) return false;
      if (kind === "datasets" && !isDataset) return false;
      if (!q) return true;
      return (b.paper.title + " " + (b.paper.authors || []).join(" ") + " " + (b.paper.venue || b.paper.publisher || "")).toLowerCase().indexOf(q) !== -1;
    });
    renderKinds();

    results.replaceChildren();
    if (!list.length) {
      results.append(el("div", { class: "empty" }, q
        ? [el("b", { text: "No matches" }), "No saved papers match “" + filter.value + "”."]
        : collection
          ? [el("b", { text: "This collection is empty" }), "Open a paper or dataset and use Collections to add it here."]
          : [el("b", { text: "Nothing saved yet" }), el("span", {}, ["Search for papers or datasets and press Save to build your library. ", el("a", { href: "/research", text: "Find papers" }), " · ", el("a", { href: "/datasets", text: "Find datasets" })])]));
      return;
    }
    list.forEach(function (b) {
      var chips = b.collections.map(function (id) {
        var c = data.collections.find(function (x) { return x.id === id; });
        return c ? el("button", { type: "button", class: "tag", text: c.name, onclick: function () { select(c.id); } }) : null;
      });
      var extra = collection ? [el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove from collection", onclick: async function () {
        try {
          await K.api("/api/library/collections/" + collection.id + "/papers?paperId=" + encodeURIComponent(b.paper.id), { method: "DELETE" });
          K.toast("Removed from " + collection.name);
          await load();
        } catch (err) { K.toast(err.message); }
      } })] : [];
      var card = K.papers.itemCard(b.paper, { saved: true, extraActions: extra });
      if (chips.length) card.insertBefore(el("div", { class: "tags" }, chips), card.querySelector(".paper-foot"));
      results.append(card);
    });
  }

  async function load() {
    try {
      data = await K.papers.loadLibrary(true);
      render();
    } catch (err) {
      results.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load your library" }), err.message]));
    }
  }

  newForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    var input = newForm.querySelector("input");
    if (!input.value.trim()) return input.focus();
    try {
      var created = await K.api("/api/library/collections", { method: "POST", body: { name: input.value } });
      input.value = "";
      active = created.collection.id;
      await load();
      K.toast("Collection created");
    } catch (err) { K.toast(err.message); }
  });
  filter.addEventListener("input", render);
  // Unsaving from a card or changing collections in the picker refreshes the view
  document.addEventListener("kowari:saved", load);
  document.addEventListener("kowari:library-changed", load);

  load();
})();
