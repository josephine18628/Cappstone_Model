// Diagram editor: write Mermaid, PlantUML, D2, Graphviz and more; Kroki draws it as you type.
// Saved automatically; can be shared with a project, downloaded, or added to a document.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var id = new URLSearchParams(location.search).get("id") || "";
  var $ = function (s) { return document.querySelector(s); };
  var title = $(".doc-title");
  var status = $(".doc-status");
  var code = $(".dg-editor textarea");
  var lines = $(".dg-lines");
  var typeSelect = $("[data-type]");
  var templateSelect = $("[data-template]");
  var docsLink = $(".dg-docs");
  var img = $(".dg-canvas img");
  var errorBox = $(".dg-error");
  var previewStatus = $("[data-preview-status]");
  var projectSelect = $(".dg-project select");
  var TEMPLATES = window.KowariDiagramTemplates;
  var diagram = null;
  var lastSvg = "";
  var zoom = "fit";

  document.querySelectorAll("[data-k-icon]").forEach(function (n) { n.innerHTML = K.icon(n.getAttribute("data-k-icon")); });

  function setStatus(text) { status.textContent = text; }
  function numberLines() {
    var n = code.value.split("\n").length;
    var out = "";
    for (var i = 1; i <= n; i++) out += i + "\n";
    lines.textContent = out;
  }
  code.addEventListener("scroll", function () { lines.scrollTop = code.scrollTop; });
  // Tab inserts spaces instead of leaving the editor
  code.addEventListener("keydown", function (e) {
    if (e.key !== "Tab" || e.shiftKey) return;
    e.preventDefault();
    var s = code.selectionStart;
    code.setRangeText("  ", s, code.selectionEnd, "end");
    code.dispatchEvent(new Event("input"));
  });

  // ---------- Preview (shown as an image, so nothing in the SVG can run) ----------
  var previewUrl = null;
  function showSvg(svg) {
    lastSvg = svg;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    img.src = previewUrl;
    img.hidden = false;
    errorBox.hidden = true;
    applyZoom();
  }
  function applyZoom() {
    img.classList.toggle("fit", zoom === "fit");
    img.style.width = zoom === "fit" ? "" : (img.naturalWidth * zoom) + "px";
    $("[data-zoom=fit]").textContent = zoom === "fit" ? "Fit" : Math.round(zoom * 100) + "%";
  }
  img.addEventListener("load", applyZoom);
  document.querySelectorAll("[data-zoom]").forEach(function (b) {
    b.addEventListener("click", function () {
      var v = b.getAttribute("data-zoom");
      var current = zoom === "fit" ? Math.min(1, img.clientWidth / (img.naturalWidth || 1)) : zoom;
      zoom = v === "fit" ? (zoom === "fit" ? 1 : "fit") : Math.min(4, Math.max(0.25, current + (v === "+" ? 0.25 : -0.25)));
      applyZoom();
    });
  });

  var renderTimer = null;
  var renderSeq = 0;
  function schedulePreview() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(preview, 500);
  }
  async function preview() {
    var seq = ++renderSeq;
    previewStatus.textContent = "Drawing…";
    try {
      var res = await fetch("/api/diagrams/render", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: typeSelect.value, source: code.value }) });
      var data = await res.json().catch(function () { return {}; });
      if (seq !== renderSeq) return;
      if (!res.ok) {
        previewStatus.textContent = data.syntax ? "Fix the highlighted problem to update the picture" : "Couldn't draw";
        errorBox.textContent = data.error || "Couldn't draw this diagram.";
        errorBox.hidden = false;
        img.classList.add("stale");
        return;
      }
      img.classList.remove("stale");
      showSvg(data.svg);
      previewStatus.textContent = "Up to date";
    } catch (err) {
      if (seq === renderSeq) previewStatus.textContent = "Offline";
    }
  }

  // ---------- Saving ----------
  var saveTimer = null;
  var pending = {};
  function save(fields, delay) {
    Object.assign(pending, fields);
    setStatus("Saving…");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async function () {
      var body = pending;
      pending = {};
      try {
        var res = await K.api("/api/diagrams/" + encodeURIComponent(id), { method: "PATCH", body: body });
        setStatus(res.renderError ? "Saved (the picture shows the last version that drew)" : "All changes saved");
      } catch (err) {
        setStatus(err.message);
      }
    }, delay === undefined ? 1200 : delay);
  }
  window.addEventListener("beforeunload", function (e) { if (Object.keys(pending).length) e.preventDefault(); });

  code.addEventListener("input", function () { numberLines(); schedulePreview(); save({ source: code.value }); });
  title.addEventListener("input", function () { document.title = (title.value || "Untitled diagram") + " | Kowari"; save({ title: title.value }, 800); });
  typeSelect.addEventListener("change", function () { docsLink.href = window.KowariDiagramDocs[typeSelect.value] || "https://docs.kroki.io/"; schedulePreview(); save({ type: typeSelect.value }, 0); });
  templateSelect.addEventListener("change", function () {
    var t = TEMPLATES.find(function (x) { return x.id === templateSelect.value; });
    templateSelect.value = "";
    if (!t) return;
    // Keep the old text one undo away (Ctrl+Z)
    code.focus();
    code.select();
    document.execCommand("insertText", false, t.source);
    if (code.value !== t.source) code.value = t.source;
    typeSelect.value = t.type;
    docsLink.href = window.KowariDiagramDocs[t.type] || "https://docs.kroki.io/";
    numberLines();
    schedulePreview();
    save({ source: t.source, type: t.type }, 0);
  });
  projectSelect.addEventListener("change", async function () {
    try {
      await K.api("/api/diagrams/" + encodeURIComponent(id), { method: "PATCH", body: { projectId: projectSelect.value || null } });
      K.toast(projectSelect.value ? "Shared with " + projectSelect.selectedOptions[0].textContent : "Now private");
    } catch (err) { K.toast(err.message); }
  });

  // ---------- Download ----------
  var menu = $(".dg-menu");
  $("[data-download]").addEventListener("click", function () { menu.hidden = !menu.hidden; });
  document.addEventListener("click", function (e) { if (!e.target.closest(".xd-pop-wrap")) menu.hidden = true; });
  function saveBlob(blob, ext) {
    var a = el("a", { href: URL.createObjectURL(blob), download: (title.value || "diagram").replace(/[\\/:*?"<>|]+/g, " ").trim() + "." + ext });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
  }
  function toPng(svg) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      image.onload = function () {
        var scale = 2; // sharp on screens and in print
        var canvas = el("canvas", { width: String(image.naturalWidth * scale), height: String(image.naturalHeight * scale) });
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error("Couldn't make the PNG.")); }, "image/png");
      };
      image.onerror = function () { URL.revokeObjectURL(url); reject(new Error("Couldn't make the PNG.")); };
      image.src = url;
    });
  }
  menu.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-format]");
    if (!b) return;
    menu.hidden = true;
    if (!lastSvg) return K.toast("Draw the diagram first.");
    if (b.getAttribute("data-format") === "svg") return saveBlob(new Blob([lastSvg], { type: "image/svg+xml" }), "svg");
    try { saveBlob(await toPng(lastSvg), "png"); } catch (err) { K.toast(err.message); }
  });

  // ---------- Add to a document ----------
  $("[data-add-doc]").addEventListener("click", async function () {
    if (!lastSvg) return K.toast("Draw the diagram first.");
    clearTimeout(saveTimer);
    if (Object.keys(pending).length) { var body = pending; pending = {}; await K.api("/api/diagrams/" + encodeURIComponent(id), { method: "PATCH", body: body }).catch(function () {}); }
    var overlay = el("div", { class: "modal-backdrop" });
    var list = el("div", { class: "picker-list" }, [el("p", { class: "muted small", text: "Loading documents…" })]);
    var close = function () { overlay.remove(); };
    var go = function (docId) { location.href = "/doc?id=" + encodeURIComponent(docId) + "&insertDiagram=" + encodeURIComponent(id); };
    overlay.append(el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": "Add to document" }, [
      el("div", { class: "modal-head" }, [el("div", {}, [el("h2", { text: "Add to a document" }), el("p", { class: "muted", text: "The diagram is added at the end with a numbered figure caption." })]),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
      list,
      el("div", { class: "card-actions" }, [el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "New document with this diagram", onclick: async function () {
        try {
          var res = await K.api("/api/documents", { method: "POST", body: { title: title.value || "Untitled", projectId: diagram.role === "owner" ? diagram.projectId : null } });
          go(res.document.id);
        } catch (err) { K.toast(err.message); }
      } })]),
    ]));
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.body.append(overlay);
    try {
      var data = await K.api("/api/documents");
      list.replaceChildren.apply(list, data.documents.length ? data.documents.map(function (d) {
        return el("button", { type: "button", class: "picker-item", onclick: function () { go(d.id); } }, [
          el("span", { class: "doc-icon", html: K.fileIcon("document", 28) }),
          el("span", { class: "doc-text" }, [el("b", { text: d.title || "Untitled" }), el("span", { class: "muted", text: d.projectTitle ? "In " + d.projectTitle : "Private" })]),
        ]);
      }) : [el("p", { class: "muted small", text: "You don't have any documents yet." })]);
    } catch (err) { list.replaceChildren(el("p", { class: "muted small", text: err.message })); }
  });

  // ---------- Load ----------
  async function init() {
    if (!id) throw new Error("No diagram selected.");
    var data = await K.api("/api/diagrams/" + encodeURIComponent(id));
    diagram = data.diagram;
    Object.keys(data.types).forEach(function (t) { typeSelect.append(el("option", { value: t, text: data.types[t] })); });
    TEMPLATES.forEach(function (t) { templateSelect.append(el("option", { value: t.id, text: t.name + " (" + (data.types[t.type] || t.type) + ")" })); });
    title.value = diagram.title;
    document.title = diagram.title + " | Kowari";
    typeSelect.value = diagram.type;
    docsLink.href = window.KowariDiagramDocs[diagram.type] || "https://docs.kroki.io/";
    code.value = diagram.source;
    numberLines();
    setStatus("All changes saved");
    if (diagram.role === "owner") {
      var projects = await K.api("/api/projects").catch(function () { return { owned: [] }; });
      projects.owned.forEach(function (p) { projectSelect.append(el("option", { value: p.id, text: p.title })); });
      projectSelect.value = diagram.projectId || "";
    } else {
      projectSelect.replaceChildren(el("option", { text: diagram.project ? diagram.project.title : "Shared" }));
      projectSelect.disabled = true;
    }
    if (diagram.hasPreview) {
      var res = await fetch("/api/diagrams/" + encodeURIComponent(id) + "/svg", { credentials: "same-origin" });
      if (res.ok) { showSvg(await res.text()); previewStatus.textContent = "Up to date"; }
    }
    if (!diagram.hasPreview && code.value.trim()) preview();
  }
  init().catch(function (err) { setStatus(err.message); });
})();
