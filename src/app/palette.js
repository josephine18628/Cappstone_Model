// Command palette (⌘K / Ctrl+K), modelled on Loopo's: jump to any page, project, task, document or
// diagram, or run an action. Loaded by shell.js the first time it's opened.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var cache = null;
  var cachedAt = 0;
  var layer = null;

  var PAGES = [
    ["Overview", "/dashboard", "grid"], ["Research", "/research", "search"], ["Datasets", "/datasets", "database"], ["Library", "/library", "bookmark"],
    ["Projects", "/projects", "folder"], ["Team", "/team", "users"], ["Ideas", "/ideas", "bulb"], ["Documents", "/documents", "doc"],
    ["Resources", "/resources", "shapes"], ["Milestones", "/milestones", "cal"], ["Settings", "/settings", "gear"], ["Agents", "/agents", "plug"],
  ];
  var ACTIONS = [
    ["Find a project idea", "Talk to the Idea Coach", "/ideas", "bulb", "I"],
    ["New document", "Blank, Ashesi report or proposal", "/documents", "doc", "D"],
    ["New spreadsheet", "Formulas, charts, Excel and CSV", "/documents", "rows", ""],
    ["New diagram", "Flowcharts, ER, sequence and more", "/resources", "shapes", ""],
    ["Upload a PDF or Word file", "Open it in the viewer", "/documents", "upload", ""],
    ["Invite a teammate", "Work on projects together", "/team", "users", ""],
    ["Connect an agent", "Claude, ChatGPT, Cursor…", "/agents", "plug", ""],
  ];

  async function load() {
    if (cache && Date.now() - cachedAt < 60000) return cache;
    var get = function (path) { return K.api(path).catch(function () { return null; }); };
    var r = await Promise.all([get("/api/projects"), get("/api/documents"), get("/api/tasks/mine"), get("/api/diagrams"), K.user]);
    cache = {
      projects: r[0] ? r[0].owned.concat(r[0].shared) : [],
      documents: r[1] ? r[1].documents : [],
      tasks: r[2] ? r[2].tasks : [],
      diagrams: r[3] ? r[3].diagrams : [],
      admin: r[4] && r[4].isAdmin,
    };
    cachedAt = Date.now();
    return cache;
  }

  function matches(q, text) {
    if (!q) return true;
    var hay = text.toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) > -1; });
  }

  function close() {
    if (!layer) return;
    layer.remove();
    layer = null;
  }

  function openPalette() {
    if (layer) { close(); return; }
    var input = el("input", { type: "text", class: "cp-input", placeholder: "Search pages, projects, tasks, documents…", "aria-label": "Search Kowari", autocomplete: "off", spellcheck: "false", role: "combobox", "aria-expanded": "true", "aria-controls": "cp-list" });
    var list = el("div", { class: "cp-list", id: "cp-list", role: "listbox" });
    var count = el("span", { class: "cp-count" });
    var box = el("div", { class: "cp-box", role: "dialog", "aria-modal": "true", "aria-label": "Command palette" }, [
      el("div", { class: "cp-search" }, [el("span", { html: K.icon("search") }), input, el("kbd", { text: "esc" })]),
      list,
      el("div", { class: "cp-foot" }, [el("span", {}, [el("kbd", { text: "↑↓" }), " Navigate"]), el("span", {}, [el("kbd", { text: "↵" }), " Open"]), el("span", {}, [el("kbd", { text: navigator.platform.indexOf("Mac") > -1 ? "⌘ K" : "Ctrl K" }), " Toggle"]), el("span", { class: "spacer" }), count]),
    ]);
    layer = el("div", { class: "cp-layer" }, [box]);
    layer.addEventListener("pointerdown", function (e) { if (e.target === layer) close(); });
    document.body.append(layer);
    input.focus();

    var items = [];
    var active = 0;
    var data = null;

    function row(item, index) {
      var b = el("a", { class: "cp-item" + (index === active ? " on" : ""), href: item.href, role: "option", "aria-selected": String(index === active), id: "cp-" + index }, [
        el("span", { class: "cp-icon" + (item.tone ? " " + item.tone : ""), html: K.icon(item.icon) }),
        el("span", { class: "cp-text" }, [el("b", { text: item.title }), item.sub ? el("span", { text: item.sub }) : null]),
        item.meta ? el("span", { class: "cp-meta", text: item.meta }) : null,
        index === active ? el("kbd", { text: "↵" }) : null,
      ]);
      b.addEventListener("mouseenter", function () { if (active !== index) { active = index; paint(); } });
      b.addEventListener("click", function () { close(); });
      return b;
    }

    function build() {
      var q = input.value.trim();
      var groups = [];
      var acts = ACTIONS.filter(function (a) { return matches(q, a[0] + " " + a[1]); }).map(function (a) { return { title: a[0], sub: a[1], href: a[2], icon: a[3], tone: "accent" }; });
      if (q.length > 1) acts.unshift({ title: "Search papers for “" + q + "”", sub: "arXiv, OpenAlex, Crossref and more", href: "/research?q=" + encodeURIComponent(q), icon: "search", tone: "accent" });
      if (acts.length) groups.push(["Actions", acts.slice(0, q ? 6 : 4)]);
      if (data) {
        var tasks = data.tasks.filter(function (t) { return matches(q, t.title + " " + t.projectTitle); }).map(function (t) {
          return { title: t.title, sub: t.projectTitle, meta: t.dueDate ? new Date(t.dueDate + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "", href: "/project?id=" + encodeURIComponent(t.projectId) + "&task=" + encodeURIComponent(t.id) + "#board", icon: "check" };
        });
        if (tasks.length) groups.push(["My tasks", tasks.slice(0, q ? 8 : 4)]);
        var projects = data.projects.filter(function (p) { return matches(q, p.title + " " + (p.description || "")); }).map(function (p) { return { title: p.title, sub: (p.stage || "") + (p.owner ? " · " + p.owner.name : ""), href: "/project?id=" + encodeURIComponent(p.id), icon: "folder" }; });
        if (projects.length) groups.push(["Projects", projects.slice(0, q ? 8 : 4)]);
        var docs = data.documents.filter(function (d) { return matches(q, d.title + " " + (d.projectTitle || "")); }).map(function (d) { return { title: d.title, sub: d.projectTitle || "Document", href: "/doc?id=" + encodeURIComponent(d.id), icon: "doc" }; });
        if (docs.length) groups.push(["Documents", docs.slice(0, q ? 8 : 3)]);
        var diagrams = q ? data.diagrams.filter(function (d) { return matches(q, d.title); }).map(function (d) { return { title: d.title, sub: "Diagram", href: "/diagram?id=" + encodeURIComponent(d.id), icon: "shapes" }; }) : [];
        if (diagrams.length) groups.push(["Diagrams", diagrams.slice(0, 5)]);
      }
      var pages = PAGES.concat(data && data.admin ? [["Admin", "/admin", "shield"]] : []).filter(function (p) { return matches(q, p[0]); }).map(function (p) { return { title: p[0], href: p[1], icon: p[2] }; });
      if (pages.length) groups.push(["Pages", pages.slice(0, q ? 6 : 12)]);
      return groups;
    }

    function paint() {
      var groups = build();
      var total = groups.reduce(function (n, g) { return n + g[1].length; }, 0);
      if (active >= total) active = Math.max(0, total - 1);
      items = [];
      var nodes = [];
      groups.forEach(function (g) {
        nodes.push(el("p", { class: "cp-group", text: g[0] }));
        g[1].forEach(function (item) { nodes.push(row(item, items.length)); items.push(item); });
      });
      if (!items.length) nodes.push(el("p", { class: "cp-empty", text: data ? "Nothing matches “" + input.value + "”." : "Loading…" }));
      list.replaceChildren.apply(list, nodes);
      list.querySelectorAll(".cp-item").forEach(function (n, i) { n.classList.toggle("on", i === active); n.setAttribute("aria-selected", String(i === active)); });
      input.setAttribute("aria-activedescendant", "cp-" + active);
      count.textContent = items.length + " result" + (items.length === 1 ? "" : "s");
      var on = list.querySelector(".cp-item.on");
      if (on) on.scrollIntoView({ block: "nearest" });
    }

    input.addEventListener("input", function () { active = 0; paint(); });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
      else if (e.key === "Enter" && items[active]) { e.preventDefault(); var href = items[active].href; close(); location.href = href; }
    });
    paint();
    load().then(function (d) { data = d; if (layer) paint(); });
  }

  window.KowariPalette = { open: openPalette, close: close };
})();
