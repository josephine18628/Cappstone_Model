// Documents: start a blank document or the Ashesi template; list what you and your teams are writing.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var list = document.querySelector(".doc-list");
  var uploadArt = document.querySelector("[data-file-icons]");
  if (uploadArt) uploadArt.innerHTML = K.fileIcon("pdf", 40) + K.fileIcon("docx", 40);
  var projectSelect = document.querySelector(".new-doc-project select");

  function when(ms) {
    var mins = Math.round((Date.now() - ms) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + " h ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function editorPath(template) {
    template = String(template || "");
    return template.indexOf("latex-") === 0 ? "/tex" : template === "sheet" || template.indexOf("sheet-") === 0 ? "/sheet" : "/doc";
  }

  async function create(template, button) {
    button.disabled = true;
    try {
      var res = await K.api("/api/documents", { method: "POST", body: { template: template, projectId: projectSelect.value || null } });
      location.href = editorPath(template) + "?id=" + encodeURIComponent(res.document.id);
    } catch (err) {
      K.toast(err.message);
      button.disabled = false;
    }
  }

  // Import an Excel/CSV file: a new spreadsheet document, which imports the file the moment it opens
  var sheetImport = document.querySelector("[data-sheet-import] input");
  if (sheetImport) sheetImport.addEventListener("change", async function () {
    var file = sheetImport.files[0];
    sheetImport.value = "";
    if (!file) return;
    if (!/\.(xlsx|xls|csv|tsv)$/i.test(file.name)) return K.toast("Choose an Excel (.xlsx or .xls) or CSV file.");
    if (file.size > 3 * 1024 * 1024) return K.toast("That file is over 3 MB: create a blank spreadsheet and use Import inside it.");
    try {
      var buf = new Uint8Array(await file.arrayBuffer());
      var bin = "";
      for (var i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      var res = await K.api("/api/documents", { method: "POST", body: { template: "sheet", title: file.name.replace(/\.[^.]+$/, ""), projectId: projectSelect.value || null } });
      sessionStorage.setItem("kowari-sheet-import-" + res.document.id, JSON.stringify({ name: file.name, data: btoa(bin) }));
      location.href = "/sheet?id=" + encodeURIComponent(res.document.id);
    } catch (err) {
      K.toast(err.message || "That file couldn't be imported.");
    }
  });

  document.querySelectorAll(".new-doc").forEach(function (b) {
    b.addEventListener("click", function () { create(b.getAttribute("data-template"), b); });
  });

  async function load() {
    var data = await K.api("/api/documents");
    list.replaceChildren();
    if (!data.documents.length) {
      list.append(el("div", { class: "empty" }, [el("b", { text: "No documents yet" }), "Start with the Ashesi template above: your title pages, front matter and contents are set up for you."]));
      return;
    }
    list.append(el("h2", { class: "section-title", text: "Recent" }));
    data.documents.forEach(function (d) {
      var TPL = { ashesi: "Ashesi template", proposal: "Proposal template", "latex-ashesi": "LaTeX · Ashesi", "latex-ieee": "LaTeX · IEEE", "latex-article": "LaTeX", sheet: "Spreadsheet", "sheet-budget": "Spreadsheet · Budget", "sheet-survey": "Spreadsheet · Survey", "sheet-data": "Spreadsheet · Experiment log", "sheet-plan": "Spreadsheet · Plan" };
      var meta = [TPL[d.template] || null, d.projectTitle ? "In " + d.projectTitle : "Private", d.role === "owner" ? null : "Owned by " + d.ownerName, "Edited " + when(d.updatedAt) + (d.lastEditedBy ? " by " + d.lastEditedBy : "")].filter(Boolean).join(" · ");
      var isSheet = editorPath(d.template) === "/sheet";
      list.append(el("a", { class: "doc-row", href: editorPath(d.template) + "?id=" + encodeURIComponent(d.id) }, [
        el("span", { class: "doc-icon", html: K.fileIcon(isSheet ? "xlsx" : "document") }),
        el("span", { class: "doc-text" }, [el("b", { text: d.title || "Untitled" }), el("span", { class: "muted", text: meta })]),
        el("span", { html: K.icon("chev") }),
      ]));
    });
  }

  // ---------- Uploaded PDF and Word files ----------
  var fileSection = document.querySelector(".file-section");
  var uploadInput = document.querySelector("[data-upload] input");

  function size(bytes) {
    return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB";
  }

  uploadInput.addEventListener("change", async function () {
    var file = uploadInput.files[0];
    uploadInput.value = "";
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) return K.toast("Only PDF and Word (.docx) files can be uploaded.");
    if (file.size > 25 * 1024 * 1024) return K.toast("Files can be up to 25 MB.");
    var form = new FormData();
    form.append("file", file);
    if (projectSelect.value) form.append("projectId", projectSelect.value);
    K.toast("Uploading " + file.name + "…");
    try {
      var res = await fetch("/api/files", { method: "POST", body: form, credentials: "same-origin" });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(body.error || "Upload failed.");
      K.toast("Uploaded " + body.file.name);
      loadFiles();
    } catch (err) {
      K.toast(err.message);
    }
  });

  async function loadFiles() {
    var data = await K.api("/api/files");
    fileSection.replaceChildren();
    if (!data.files.length) return;
    fileSection.append(el("h2", { class: "section-title", text: "Files" }));
    data.files.forEach(function (f) {
      var url = "/api/files/" + encodeURIComponent(f.id);
      var meta = [f.kind === "pdf" ? "PDF" : "Word", size(f.size), f.projectTitle ? "In " + f.projectTitle : "Private", f.role === "owner" ? null : "Uploaded by " + f.ownerName, (f.updatedAt > f.createdAt ? "Edited " : "") + when(f.updatedAt || f.createdAt)].filter(Boolean).join(" · ");
      var actions = [el("a", { class: "icon-btn", href: url + "?download=1", "aria-label": "Download " + f.name, title: "Download", html: K.icon("download") })];
      if (f.role === "owner") {
        actions.push(el("button", { class: "icon-btn", type: "button", "aria-label": "Delete " + f.name, title: "Delete", html: K.icon("trash"), onclick: function () {
          // In-page confirmation instead of window.confirm
          row.replaceWith(el("div", { class: "confirm-bar" }, [
            el("span", { text: "Delete “" + f.name + "”? It's removed for everyone it's shared with and can't be recovered." }),
            el("button", { class: "btn btn-sm danger-solid", type: "button", text: "Delete file", onclick: async function () {
              try { await K.api(url, { method: "DELETE" }); K.toast("File deleted"); } catch (err) { K.toast(err.message); }
              loadFiles();
            } }),
            el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: loadFiles }),
          ]));
        } }));
      }
      var row = el("div", { class: "doc-row" }, [
        el("span", { class: "doc-icon", html: K.fileIcon(f.kind) }),
        el("a", { class: "doc-text", href: "/file?id=" + encodeURIComponent(f.id) }, [el("b", { text: f.name }), el("span", { class: "muted", text: meta })]),
        el("span", { class: "card-actions" }, actions),
      ]);
      fileSection.append(row);
    });
  }

  K.api("/api/projects").then(function (p) {
    p.owned.forEach(function (proj) { projectSelect.append(el("option", { value: proj.id, text: proj.title })); });
  }).catch(function () {});
  loadFiles().catch(function () {});
  load().catch(function (err) { list.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load documents" }), err.message])); });
})();
