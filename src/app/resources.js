// Resources: diagrams drawn with Kroki. Start from a template; your diagrams and your teams' are listed below.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var grid = document.querySelector(".diagram-grid");
  var templates = document.querySelector(".template-grid");
  var projectSelect = document.querySelector(".resource-project select");
  var TYPES = {};
  document.querySelector("[data-res-icon]").innerHTML = K.icon("shapes");

  function when(ms) {
    var mins = Math.round((Date.now() - ms) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + " h ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  async function create(t, button) {
    button.disabled = true;
    try {
      var res = await K.api("/api/diagrams", { method: "POST", body: { title: t.id === "blank" ? "Untitled diagram" : t.name, type: t.type, source: t.source, projectId: projectSelect.value || null } });
      location.href = "/diagram?id=" + encodeURIComponent(res.diagram.id);
    } catch (err) {
      K.toast(err.message);
      button.disabled = false;
    }
  }

  window.KowariDiagramTemplates.forEach(function (t) {
    var b = el("button", { type: "button", class: "template-card" }, [
      el("b", { text: t.name }), el("span", { class: "muted", text: t.hint }), el("span", { class: "type-badge", text: t.type === "c4plantuml" ? "C4" : t.type }),
    ]);
    b.addEventListener("click", function () { create(t, b); });
    templates.append(b);
  });

  async function load() {
    var data = await K.api("/api/diagrams");
    TYPES = data.types;
    grid.replaceChildren();
    if (!data.diagrams.length) {
      grid.append(el("div", { class: "empty" }, [el("b", { text: "No diagrams yet" }), "Pick a template above to draw your first one."]));
      return;
    }
    data.diagrams.forEach(function (d) {
      var href = "/diagram?id=" + encodeURIComponent(d.id);
      var meta = [TYPES[d.type] || d.type, d.projectTitle ? "In " + d.projectTitle : "Private", d.role === "owner" ? null : "By " + d.ownerName, "Edited " + when(d.updatedAt)].filter(Boolean).join(" · ");
      var preview = d.hasPreview
        ? el("img", { src: "/api/diagrams/" + encodeURIComponent(d.id) + "/svg?v=" + d.updatedAt, alt: "", loading: "lazy" })
        : el("span", { class: "muted small", text: "No preview yet" });
      var card = el("div", { class: "diagram-card" }, [
        el("a", { class: "diagram-preview", href: href, "aria-label": "Open " + d.title }, [preview]),
        el("div", { class: "diagram-info" }, [
          el("span", { class: "doc-icon", html: K.fileIcon("image", 28) }),
          el("a", { class: "doc-text", href: href }, [el("b", { text: d.title }), el("span", { class: "muted", text: meta })]),
          d.role === "owner" ? el("button", { class: "icon-btn", type: "button", "aria-label": "Delete " + d.title, title: "Delete", html: K.icon("trash"), onclick: function () {
            // In-page confirmation instead of window.confirm
            card.replaceChildren(el("div", { class: "confirm-bar" }, [
              el("span", { text: "Delete “" + d.title + "”? This can't be undone." }),
              el("button", { class: "btn btn-sm danger-solid", type: "button", text: "Delete", onclick: async function () {
                try { await K.api("/api/diagrams/" + encodeURIComponent(d.id), { method: "DELETE" }); K.toast("Diagram deleted"); } catch (err) { K.toast(err.message); }
                load();
              } }),
              el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: load }),
            ]));
          } }) : null,
        ]),
      ]);
      grid.append(card);
    });
  }

  K.api("/api/projects").then(function (p) {
    p.owned.forEach(function (proj) { projectSelect.append(el("option", { value: proj.id, text: proj.title })); });
  }).catch(function () {});
  load().catch(function (err) { grid.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load diagrams" }), err.message])); });
})();
