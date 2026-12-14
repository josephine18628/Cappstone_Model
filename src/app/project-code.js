// The project Code tab: the project's GitHub repository. Connect GitHub, create or link the repository,
// browse folders, read and edit files, add files and commit, all as the person's own GitHub account.
//   window.KowariCode.view(ctx) -> the tab
(function () {
  var K = window.Kowari;
  var el = K.el;
  var S = { ctx: null, info: null, account: null, path: "", ref: null, file: null, mode: "browse", branches: null, root: null };

  function pid() { return S.ctx.projectId(); }
  function base() { return "/api/projects/" + encodeURIComponent(pid()) + "/repo"; }
  function connectUrl() { return "/api/github/connect?return=" + encodeURIComponent("/project?id=" + pid() + "#code"); }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : n + " B"; }
  function card(children, cls) { return el("section", { class: "pw-card code-card " + (cls || "") }, children.filter(Boolean)); }

  function load() {
    S.root.replaceChildren(el("p", { class: "muted loading-line", text: "Loading the repository…" }));
    Promise.all([K.api(base()), K.api("/api/github/account").catch(function () { return { available: false }; })]).then(function (r) {
      S.info = r[0];
      S.account = r[1];
      paint();
    }).catch(function (e) { S.root.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load the repository" }), e.message])); });
  }

  function paint() {
    var i = S.info;
    if (!i.available) {
      S.root.replaceChildren(card([el("div", { class: "code-hero" }, [el("span", { class: "code-hero-icon", html: K.brand("github", 26) }), el("div", {}, [el("h2", { text: "GitHub isn't set up on Kowari yet" }), el("p", { class: "muted", text: "Once your admin connects the Kowari GitHub App, projects can create and work in a GitHub repository here." })])])]));
      return;
    }
    if (!i.repo) return S.root.replaceChildren(setup());
    S.root.replaceChildren(repoView());
  }

  // ---------- no repository yet ----------
  function connectBlock(text) {
    return el("div", { class: "code-hero" }, [
      el("span", { class: "code-hero-icon", html: K.brand("github", 26) }),
      el("div", {}, [
        el("h2", { text: "Connect GitHub" }),
        el("p", { class: "muted", text: text }),
        el("div", { class: "card-actions" }, [el("a", { class: "btn btn-primary", href: connectUrl(), html: K.brand("github") + "Connect GitHub" })]),
        el("p", { class: "muted small", text: "You'll sign in on GitHub and choose which repositories Kowari may use. Kowari acts as you, only in those repositories, and you can disconnect any time in Settings." }),
      ]),
    ]);
  }

  function setup() {
    var i = S.info;
    if (!i.you.canManage) {
      return card([el("div", { class: "code-hero" }, [el("span", { class: "code-hero-icon", html: K.brand("github", 26) }), el("div", {}, [el("h2", { text: "No repository yet" }), el("p", { class: "muted", text: "The project's owner can create a GitHub repository for it, or link one they already have. It will show up here for everyone on the project." })])])]);
    }
    if (!i.you.connected) return card([connectBlock("Create a GitHub repository for this project, or link one you already have. Your team can then read the code and commit to it from Kowari.")]);
    var installed = S.account && S.account.installed;
    var name = el("input", { type: "text", value: i.suggestedName, maxlength: "100", "aria-label": "Repository name", spellcheck: "false" });
    var priv = el("input", { type: "checkbox", checked: true });
    var create = el("button", { type: "submit", class: "btn btn-primary", html: K.icon("plus") + "Create repository" });
    var createForm = el("form", { class: "code-create" }, [
      el("h3", { text: "Create a new repository" }),
      el("p", { class: "muted small", text: "On your GitHub account (" + (i.you.login || "you") + "), with a README from this project's title and description." }),
      el("label", { class: "field" }, [el("span", { class: "field-label", text: "Name" }), el("span", { class: "input" }, [el("span", { class: "muted", text: (i.you.login || "you") + " / " }), name])]),
      el("label", { class: "check-row" }, [priv, el("span", { text: "Private (only people you add on GitHub can see it)" })]),
      el("div", { class: "card-actions" }, [create]),
    ]);
    createForm.addEventListener("submit", function (e) {
      e.preventDefault();
      create.disabled = true;
      create.textContent = "Creating…";
      K.api(base(), { method: "POST", body: { action: "create", name: name.value, private: priv.checked } }).then(function (r) {
        K.toast("Created " + r.repo.fullName);
        load();
      }).catch(function (err) { K.toast(err.message); create.disabled = false; create.innerHTML = K.icon("plus") + "Create repository"; });
    });

    var picker = el("div", { class: "code-pick" }, [el("p", { class: "muted small", text: "Loading your repositories…" })]);
    var linkBlock = el("div", { class: "code-link" }, [
      el("h3", { text: "Or link one you already have" }),
      picker,
      el("p", { class: "muted small" }, ["Don't see it? ", el("a", { href: i.installUrl, target: "_blank", rel: "noopener noreferrer", text: "Give Kowari access to more repositories" }), " on GitHub, then come back."]),
    ]);
    K.api("/api/github/repos").then(function (r) {
      if (!r.repos.length) { picker.replaceChildren(el("p", { class: "muted small", text: "Kowari doesn't have access to any of your repositories yet." })); return; }
      var search = el("input", { type: "search", placeholder: "Find a repository", "aria-label": "Find a repository" });
      var list = el("ul", { class: "code-repos" });
      function draw() {
        var q = search.value.trim().toLowerCase();
        list.replaceChildren.apply(list, r.repos.filter(function (x) { return !q || x.fullName.toLowerCase().indexOf(q) > -1; }).slice(0, 30).map(function (x) {
          var b = el("button", { type: "button", class: "code-repo" }, [
            el("span", { class: "code-repo-name" }, [el("b", { text: x.fullName }), x.private ? el("span", { class: "role-tag", text: "Private" }) : null]),
            x.description ? el("span", { class: "muted small", text: x.description }) : null,
          ].filter(Boolean));
          b.addEventListener("click", function () {
            b.disabled = true;
            K.api(base(), { method: "POST", body: { action: "link", fullName: x.fullName } }).then(function () { K.toast("Linked " + x.fullName); load(); }).catch(function (err) { K.toast(err.message); b.disabled = false; });
          });
          return el("li", {}, [b]);
        }));
      }
      search.addEventListener("input", draw);
      picker.replaceChildren(el("label", { class: "input" }, [el("span", { html: K.icon("search") }), search]), list);
      draw();
    }).catch(function (err) { picker.replaceChildren(el("p", { class: "muted small", text: err.message })); });

    return card([
      el("div", { class: "code-hero" }, [el("span", { class: "code-hero-icon", html: K.brand("github", 26) }), el("div", {}, [el("h2", { text: "Add a repository to this project" }), el("p", { class: "muted", text: "Connected as " + (i.you.login || "you") + " on GitHub." })])]),
      installed === false ? el("div", { class: "notice warn" }, ["Kowari isn't installed on your GitHub account yet, so it can't reach your repositories. ", el("a", { href: i.installUrl, target: "_blank", rel: "noopener noreferrer", text: "Install Kowari on GitHub" }), ", then come back and refresh."]) : null,
      el("div", { class: "code-setup" }, [createForm, linkBlock]),
    ]);
  }

  // ---------- a linked repository ----------
  function repoView() {
    var i = S.info;
    var r = i.repo;
    S.ref = S.ref || r.defaultBranch;
    var head = el("div", { class: "code-head" }, [
      el("span", { class: "code-head-icon", html: K.brand("github", 22) }),
      el("div", { class: "code-head-text" }, [
        el("a", { class: "code-repo-link", href: r.url, target: "_blank", rel: "noopener noreferrer", text: r.fullName }),
        el("span", { class: "muted small" }, [r.private ? "Private" : "Public", " · ", i.you.connected ? "You're connected as " + i.you.login : "You're not connected to GitHub"]),
      ]),
      el("span", { class: "spacer" }),
      branchPicker(),
      i.you.canWrite ? el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("plus") + "New file", onclick: function () { S.mode = "new"; S.file = null; drawMain(); } }) : null,
      el("a", { class: "btn btn-ghost btn-sm", href: r.url, target: "_blank", rel: "noopener noreferrer", html: K.brand("github") + "Open on GitHub" }),
      i.you.canManage ? el("button", { type: "button", class: "icon-btn", title: "Unlink the repository", "aria-label": "Unlink the repository", html: K.icon("x"), onclick: unlink }) : null,
    ].filter(Boolean));
    var notices = [];
    if (!i.you.canRead) notices.push(connectBlock("This repository is private. Connect your GitHub account to read it here (you'll need access to it on GitHub)."));
    else if (!i.you.connected && !i.you.supervisor) notices.push(el("div", { class: "notice" }, ["You're reading this public repository without GitHub connected. ", el("a", { href: connectUrl(), text: "Connect GitHub" }), " to change files from here."]));
    S.main = el("div", { class: "code-main" });
    S.commitsBox = el("div", { class: "code-commits" });
    var parts = [head].concat(notices);
    // Files, and the repository's CI, issues, pull requests and security (project-code-work.js)
    var sections = [["files", "Files"], ["actions", "Actions"], ["issues", "Issues"], ["pulls", "Pull requests"], ["security", "Security"]];
    if (i.you.canManage) sections.push(["settings", "Settings"]); // the project owner's
    S.section = S.section || "files";
    var body = el("div", { class: "code-section" });
    var tabs = el("div", { class: "range code-tabs", role: "tablist", "aria-label": "Repository" }, sections.map(function (x) {
      var on = x[0] === S.section;
      var b = el("button", { type: "button", role: "tab", class: on ? "on" : "", "aria-selected": String(on), text: x[1] });
      b.addEventListener("click", function () { S.section = x[0]; tabs.querySelectorAll("button").forEach(function (t) { var o = t === b; t.classList.toggle("on", o); t.setAttribute("aria-selected", String(o)); }); showSection(body); });
      return b;
    }));
    if (i.you.canRead) parts.push(tabs, body);
    var out = card(parts, "code-repo-card");
    if (i.you.canRead) showSection(body);
    return out;
  }

  function showSection(body) {
    if (S.section === "files" || !window.KowariCodeWork) {
      body.replaceChildren(S.main, S.commitsBox);
      drawMain();
      loadCommits();
      return;
    }
    body.replaceChildren(window.KowariCodeWork.section(S.section, { base: base(), info: S.info }));
  }

  function branchPicker() {
    var sel = el("select", { class: "pw-filter", "aria-label": "Branch" }, [el("option", { value: S.ref || S.info.repo.defaultBranch, text: S.ref || S.info.repo.defaultBranch })]);
    sel.addEventListener("change", function () { S.ref = sel.value; S.path = ""; S.file = null; S.mode = "browse"; drawMain(); loadCommits(); });
    if (S.info.you.canRead) K.api(base() + "/tree?branches=1&path=").then(function (t) {
      if (!t.branches || !t.branches.length) return;
      sel.replaceChildren.apply(sel, t.branches.map(function (b) { var o = el("option", { value: b, text: b }); if (b === S.ref) o.selected = true; return o; }));
    }).catch(function () {});
    return el("label", { class: "pw-sort-wrap", title: "Branch" }, [el("span", { html: K.icon("gantt") }), sel]);
  }

  function crumbs(path, onGo) {
    var parts = path ? path.split("/") : [];
    var items = [el("button", { type: "button", class: "link-btn", text: S.info.repo.fullName.split("/")[1], onclick: function () { onGo(""); } })];
    parts.forEach(function (p, n) {
      var to = parts.slice(0, n + 1).join("/");
      items.push(el("span", { class: "muted", text: " / " }));
      items.push(n === parts.length - 1 ? el("b", { text: p }) : el("button", { type: "button", class: "link-btn", text: p, onclick: function () { onGo(to); } }));
    });
    return el("nav", { class: "code-crumbs", "aria-label": "Folder" }, items);
  }

  function drawMain() {
    if (S.mode === "new") return S.main.replaceChildren(editor({ path: S.path ? S.path + "/" : "", content: "", sha: null }, true));
    if (S.mode === "edit" && S.file) return S.main.replaceChildren(editor(S.file, false));
    if (S.file) return S.main.replaceChildren(fileView(S.file));
    S.main.replaceChildren(el("p", { class: "muted loading-line", text: "Loading…" }));
    K.api(base() + "/tree?path=" + encodeURIComponent(S.path) + "&ref=" + encodeURIComponent(S.ref || "")).then(function (t) {
      if (t.empty) {
        S.main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "This repository is empty" }), S.info.you.canWrite ? "Add the first file with New file." : "Nothing has been committed yet."]));
        return;
      }
      var rows = t.entries.map(function (e) {
        var b = el("button", { type: "button", class: "code-entry" }, [
          el("span", { class: "code-entry-icon " + e.type, html: K.icon(e.type === "folder" ? "folder" : "doc") }),
          el("span", { class: "code-entry-name", text: e.name }),
          el("span", { class: "muted small", text: e.type === "folder" ? "" : fmtSize(e.size) }),
        ]);
        b.addEventListener("click", function () { if (e.type === "folder") { S.path = e.path; drawMain(); } else openFile(e.path); });
        return el("li", {}, [b]);
      });
      var readme = t.entries.filter(function (e) { return /^readme(\.md|\.txt)?$/i.test(e.name); })[0];
      S.main.replaceChildren.apply(S.main, [
        crumbs(S.path, function (to) { S.path = to; drawMain(); }),
        el("ul", { class: "code-entries" }, rows),
        readme ? el("div", { class: "code-readme", "data-readme": readme.path }, [el("p", { class: "muted small", text: "Loading " + readme.name + "…" })]) : null,
      ].filter(Boolean));
      if (readme) K.api(base() + "/file?path=" + encodeURIComponent(readme.path) + "&ref=" + encodeURIComponent(S.ref || "")).then(function (f) {
        var box = S.main.querySelector("[data-readme]");
        if (box && f.file.content !== null) box.replaceChildren(el("p", { class: "code-file-name", html: K.icon("doc") + readme.name }), el("pre", { class: "code-readme-text", text: f.file.content }));
      }).catch(function () {});
    }).catch(function (err) { S.main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this folder" }), err.message])); });
  }

  function openFile(path) {
    S.main.replaceChildren(el("p", { class: "muted loading-line", text: "Opening " + path + "…" }));
    K.api(base() + "/file?path=" + encodeURIComponent(path) + "&ref=" + encodeURIComponent(S.ref || "")).then(function (r) {
      S.file = r.file;
      S.mode = "view";
      drawMain();
    }).catch(function (err) { K.toast(err.message); drawMain(); });
  }

  function fileView(f) {
    var lines = f.content === null ? [] : f.content.split("\n");
    var dir = f.path.split("/").slice(0, -1).join("/");
    return el("div", { class: "code-file" }, [
      crumbs(f.path, function (to) { S.file = null; S.mode = "browse"; S.path = to === f.path ? dir : to; drawMain(); }),
      el("div", { class: "code-file-bar" }, [
        el("span", { class: "muted small", text: f.content === null ? fmtSize(f.size) : lines.length + " lines · " + fmtSize(f.size) }),
        el("span", { class: "spacer" }),
        el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("left") + "Back", onclick: function () { S.file = null; S.mode = "browse"; S.path = dir; drawMain(); } }),
        f.url ? el("a", { class: "btn btn-ghost btn-sm", href: f.url, target: "_blank", rel: "noopener noreferrer", html: K.brand("github") + "On GitHub" }) : null,
        S.info.you.canWrite && f.content !== null ? el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("edit") + "Edit", onclick: function () { S.mode = "edit"; drawMain(); } }) : null,
      ].filter(Boolean)),
      f.content === null
        ? el("div", { class: "empty" }, [el("b", { text: f.binary ? "Not a text file" : "Too big to show here" }), "Open it on GitHub to see it."])
        : el("div", { class: "code-view", role: "region", "aria-label": f.path }, [el("ol", {}, lines.map(function (l) { return el("li", { text: l || " " }); }))]),
    ]);
  }

  function editor(f, isNew) {
    var path = el("input", { type: "text", value: f.path, placeholder: "folder/name.ext", "aria-label": "File path", spellcheck: "false" });
    var text = el("textarea", { class: "code-editor", spellcheck: "false", "aria-label": "File content" });
    text.value = f.content || "";
    text.addEventListener("keydown", function (e) {
      if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); var s = text.selectionStart; text.setRangeText("  ", s, text.selectionEnd, "end"); }
    });
    var msg = el("input", { type: "text", placeholder: isNew ? "Add a file" : "Update " + f.path, maxlength: "300", "aria-label": "Commit message" });
    var save = el("button", { type: "submit", class: "btn btn-primary btn-sm", html: K.icon("check") + "Commit" });
    var form = el("form", { class: "code-edit" }, [
      el("div", { class: "code-file-bar" }, [
        isNew ? el("label", { class: "input code-path" }, [el("span", { class: "muted small", text: "Path" }), path]) : el("b", { class: "code-file-name", text: f.path }),
        el("span", { class: "spacer" }),
        el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel", onclick: function () { S.mode = S.file ? "view" : "browse"; if (isNew) S.file = null; drawMain(); } }),
      ]),
      text,
      el("div", { class: "code-commit-row" }, [
        el("label", { class: "input" }, [el("span", { html: K.icon("chat") }), msg]),
        save,
      ]),
      el("p", { class: "muted small", text: "Committed to " + (S.ref || S.info.repo.defaultBranch) + " as " + (S.info.you.login || "you") + " on GitHub." }),
    ]);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var p = (isNew ? path.value : f.path).trim().replace(/^\/+/, "");
      if (!p || /\/$/.test(p)) { K.toast("Give the file a name, like src/app.py"); return; }
      save.disabled = true;
      K.api(base() + "/file", { method: "PUT", body: { path: p, content: text.value, message: msg.value || (isNew ? "Add " + p : "Update " + p), sha: isNew ? undefined : f.sha, branch: S.ref } }).then(function (r) {
        K.toast("Committed " + (r.commit.sha || "").slice(0, 7) + ": " + (msg.value || (isNew ? "Add " : "Update ") + p));
        S.file = { path: p, content: text.value, sha: r.sha, size: new Blob([text.value]).size, url: S.info.repo.url + "/blob/" + encodeURIComponent(S.ref || S.info.repo.defaultBranch) + "/" + p };
        S.mode = "view";
        drawMain();
        loadCommits();
      }).catch(function (err) { K.toast(err.message); save.disabled = false; });
    });
    setTimeout(function () { (isNew ? path : text).focus(); }, 0);
    return form;
  }

  function loadCommits() {
    if (!S.commitsBox) return;
    S.commitsBox.replaceChildren(el("p", { class: "muted small", text: "Loading recent commits…" }));
    K.api(base() + "/commits?ref=" + encodeURIComponent(S.ref || "")).then(function (r) {
      if (!r.commits.length) { S.commitsBox.replaceChildren(); return; }
      S.commitsBox.replaceChildren(
        el("h3", { text: "Recent commits" }),
        el("ul", { class: "code-commit-list" }, r.commits.slice(0, 8).map(function (c) {
          return el("li", {}, [
            c.avatar ? el("img", { class: "avatar xs", src: c.avatar, alt: "" }) : el("span", { class: "avatar xs", text: (c.author || "?").charAt(0).toUpperCase() }),
            el("a", { href: c.url, target: "_blank", rel: "noopener noreferrer", class: "code-commit-msg", text: c.message.split("\n")[0] }),
            el("span", { class: "muted small", text: (c.author ? c.author + " · " : "") + (c.at ? S.ctx.ago(new Date(c.at).getTime()) : "") }),
            el("code", { class: "muted small", text: c.short }),
          ]);
        })),
      );
    }).catch(function () { S.commitsBox.replaceChildren(); });
  }

  function unlink() {
    var bar = el("div", { class: "confirm-bar" }, [
      el("span", { text: "Unlink " + S.info.repo.fullName + " from this project? The repository stays on GitHub." }),
      el("button", { type: "button", class: "btn btn-sm danger-solid", text: "Unlink", onclick: function () {
        K.api(base(), { method: "DELETE" }).then(function () { K.toast("Repository unlinked"); S.path = ""; S.file = null; S.ref = null; load(); }).catch(function (e) { K.toast(e.message); });
      } }),
      el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel", onclick: function () { bar.remove(); } }),
    ]);
    S.root.prepend(bar);
  }

  window.KowariCode = {
    view: function (ctx) {
      if (S.root && S.ctx === ctx) return S.root;
      S.ctx = ctx;
      S.root = el("div", { class: "code-tab" });
      // Back from GitHub's sign-in
      var q = new URLSearchParams(location.search);
      if (q.get("github") === "connected") { K.toast("GitHub connected"); try { q.delete("github"); history.replaceState(null, "", "?" + q.toString() + location.hash); } catch (e) {} }
      load();
      return S.root;
    },
    leave: function () { S.root = null; },
  };
})();
