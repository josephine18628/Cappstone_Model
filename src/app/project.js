// Project workspace: an overview with charts, the task board, list, timeline and calendar, a side panel
// for each task, and the project's documents, research, diagrams and files. Owners and assigned
// teammates see and edit the same project. The views themselves live in project-views.js.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var page = document.querySelector(".project-page");
  var params = new URLSearchParams(location.search);
  var id = params.get("id") || "";
  var TRACKS = { applied: "Applied", entrepreneurship: "Entrepreneurship", thesis: "Thesis" };
  var STAGES = { idea: "Idea", proposal: "Proposal", research: "Research", building: "Building", writing: "Writing", submitted: "Submitted" };
  var STATUS = [
    { id: "todo", label: "To do" }, { id: "doing", label: "In progress" }, { id: "review", label: "In review" }, { id: "done", label: "Done" },
  ];
  var STATUS_LABEL = {};
  STATUS.forEach(function (s) { STATUS_LABEL[s.id] = s.label; });
  var PRIORITY = { none: "No priority", low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };
  // [id, label, icon, feature]: tabs for features switched off on this account are hidden
  var ALL_TABS = [["overview", "Overview", "grid"], ["board", "Board", "kanban", "tasks"], ["list", "List", "rows", "tasks"], ["timeline", "Timeline", "gantt", "tasks"], ["calendar", "Calendar", "cal", "tasks"], ["messages", "Messages", "chat", "messages"], ["notes", "Notes", "note", "notes"], ["code", "Code", "brand:github", "github"], ["workspace", "Docs & research", "doc"]];
  var TABS = ALL_TABS;
  function hashTab() { return location.hash.slice(1).split("/")[0]; }

  var state = {
    tab: TABS.some(function (t) { return t[0] === hashTab(); }) ? hashTab() : "overview",
    work: null, // documents, papers, diagrams, files, idea (from /overview)
    data: null, // tasks, milestones, people, labels
    filters: { q: "", assignee: "", priority: "", label: "", mine: false },
    boardSort: "manual",
    unread: 0,
  };

  // ---------- small helpers ----------
  var pad = function (n) { return String(n).padStart(2, "0"); };
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function today() { return iso(new Date()); }
  function parseDay(s) { var p = s.split("-"); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function addDays(s, n) { var d = parseDay(s); d.setDate(d.getDate() + n); return iso(d); }
  function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
  function short(s) { return parseDay(s).toLocaleDateString(undefined, { day: "numeric", month: "short" }); }
  function when(ms) { return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); }
  function ago(ms) {
    var s = (Date.now() - ms) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    if (s < 86400 * 7) return Math.floor(s / 86400) + " d ago";
    return when(ms);
  }
  function relDue(date, status) {
    if (!date) return null;
    var d = daysBetween(today(), date);
    var cls = status === "done" ? "" : d < 0 ? "overdue" : d === 0 ? "today" : d <= 3 ? "soon" : "";
    var text = d === 0 ? "Today" : d === 1 ? "Tomorrow" : d === -1 ? "Yesterday" : short(date);
    return { text: text, cls: cls, days: d };
  }
  function person(email) { return (state.data && state.data.people.filter(function (p) { return p.email === email; })[0]) || null; }
  function avatar(email, cls) {
    var p = person(email);
    if (!email) return el("span", { class: "avatar " + (cls || "xs") + " unassigned", title: "Unassigned", html: K.icon("users") });
    var a = K.avatarEl(p ? p.avatar : null, p ? p.name : email, cls || "xs");
    a.title = p ? p.name : email;
    return a;
  }
  // A stable colour for each label (from the categorical palette)
  var LABEL_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
  function labelColor(label) {
    var h = 0;
    for (var i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
    return LABEL_COLORS[h % LABEL_COLORS.length];
  }
  function labelChip(label) {
    return el("span", { class: "task-label", style: "--lc:" + labelColor(label), text: label });
  }
  function priorityIcon(p) {
    if (!p || p === "none") return null;
    return el("span", { class: "prio prio-" + p, title: PRIORITY[p] + " priority", "aria-label": PRIORITY[p] + " priority" }, [el("i"), el("i"), el("i")]);
  }
  function statusDot(s) { return el("span", { class: "status-dot st-" + s, "aria-hidden": "true" }); }

  // ---------- data ----------
  function api(path, opts) { return K.api(path, opts); }

  function visibleTasks() {
    var f = state.filters;
    var me = state.me && state.me.email;
    var q = f.q.trim().toLowerCase();
    return state.data.tasks.filter(function (t) {
      if (q && (t.title + " " + t.description + " " + t.labels.join(" ")).toLowerCase().indexOf(q) < 0) return false;
      if (f.assignee === "none" ? t.assigneeEmail : f.assignee && t.assigneeEmail !== f.assignee) return false;
      if (f.priority && t.priority !== f.priority) return false;
      if (f.label && t.labels.indexOf(f.label) < 0) return false;
      if (f.mine && t.assigneeEmail !== me) return false;
      return true;
    });
  }

  function findTask(taskId) { return state.data.tasks.filter(function (t) { return t.id === taskId; })[0]; }

  // Change a task: shown at once, saved in the background, put back if the server says no
  async function updateTask(taskId, patch) {
    var t = findTask(taskId);
    if (!t) return;
    var before = JSON.parse(JSON.stringify(t));
    Object.assign(t, patch);
    if (patch.status && patch.status !== before.status) t.completedAt = patch.status === "done" ? Date.now() : null;
    redraw();
    try {
      var res = await api("/api/tasks/" + encodeURIComponent(taskId), { method: "PATCH", body: patch });
      Object.assign(t, res.task, { comments: t.comments });
      state.insights = null;
      redraw();
      if (patch.status === "done" && before.status !== "done") K.toast("Done: " + t.title);
      return t;
    } catch (err) {
      Object.keys(t).forEach(function (k) { delete t[k]; });
      Object.assign(t, before);
      redraw();
      K.toast(err.message);
    }
  }

  async function createTask(fields) {
    try {
      var res = await api("/api/projects/" + encodeURIComponent(id) + "/tasks", { method: "POST", body: fields });
      state.data.tasks.push(res.task);
      state.insights = null;
      redraw();
      return res.task;
    } catch (err) {
      K.toast(err.message);
      return null;
    }
  }

  async function deleteTask(taskId) {
    try {
      await api("/api/tasks/" + encodeURIComponent(taskId), { method: "DELETE" });
      state.data.tasks = state.data.tasks.filter(function (t) { return t.id !== taskId; });
      state.insights = null;
      closeDrawer();
      redraw();
      K.toast("Task deleted");
    } catch (err) { K.toast(err.message); }
  }

  // People changed (added, removed, new roles): fetch the project again
  function reloadWork() {
    api("/api/projects/" + encodeURIComponent(id) + "/overview").then(function (r) { state.work = r; redraw(); }).catch(function () {});
    api("/api/projects/" + encodeURIComponent(id) + "/tasks").then(function (r) { state.data = r; redraw(); }).catch(function () {});
  }

  // ---------- header ----------
  function header() {
    var w = state.work;
    var p = w.project;
    var idea = p.idea;
    var people = [w.owner].concat(w.members).filter(Boolean);
    var tasks = state.data.tasks;
    var done = tasks.filter(function (t) { return t.status === "done"; }).length;
    var pills = 30;
    var on = tasks.length ? Math.round((done / tasks.length) * pills) : 0;
    var newTask = el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "New task" });
    newTask.addEventListener("click", function () { quickCreate(); });
    return el("header", { class: "pw-head" }, [
      el("div", { class: "pw-title" }, [
        el("div", { class: "pw-badges" }, [p.track ? el("span", { class: "track-badge t-" + p.track, text: TRACKS[p.track] }) : null, el("span", { class: "stage-badge", text: STAGES[p.stage] || p.stage }), p.supervisor ? el("span", { class: "role-tag", html: K.icon("review") + "You're supervising" }) : null]),
        el("h1", { text: p.title }),
        el("p", { class: "muted", text: idea ? idea.one_liner : (p.description || "").split("\n")[0] }),
        el("div", { class: "pill-meter", role: "meter", "aria-valuenow": String(done), "aria-valuemin": "0", "aria-valuemax": String(tasks.length), "aria-label": "Tasks done" }, [
          el("div", { class: "pill-meter-head" }, [el("span", { class: "muted small", text: "Progress" }), el("span", { class: "small" }, [el("b", { text: String(done) }), el("span", { class: "muted", text: " / " + tasks.length + " tasks done" })])]),
          el("div", { class: "pill-meter-pills" }, Array.from({ length: pills }, function (_, i) { return el("i", { class: i < on ? "on" : "" }); })),
        ]),
      ]),
      el("div", { class: "pw-head-side" }, [
        el("div", { class: "pw-people" }, people.slice(0, 6).map(function (m) {
          var a = m.avatar ? K.avatarEl(m.avatar, m.name || m.email, "sm") : el("span", { class: "avatar sm", text: (m.email || "?")[0].toUpperCase() });
          a.title = (m.name || m.email) + (m === w.owner ? " (owner)" : m.role === "supervisor" ? " (supervisor)" : m.name ? "" : " (invited)");
          if (m.role === "supervisor") { var s = el("span", { class: "pw-sup", title: a.title }, [a, el("i", { html: K.icon("review") })]); return s; }
          return a;
        })),
        el("div", { class: "card-actions" }, [
          p.role === "owner" && window.KowariPeople ? window.KowariPeople.button({ projectId: id, projectTitle: p.title, members: w.members, onClose: reloadWork }) : null,
          p.ideaChatId ? el("a", { class: "btn btn-ghost btn-sm", href: "/ideas?chat=" + encodeURIComponent(p.ideaChatId), html: K.icon("spark") + "Idea chat" }) : null,
          newTask,
        ]),
      ]),
    ]);
  }

  // Tabs, and the filters that apply to the task views
  function toolbar() {
    var tabs = el("div", { class: "range pw-tabs", role: "tablist", "aria-label": "Project views" }, TABS.map(function (t) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(state.tab === t[0]), class: state.tab === t[0] ? "on" : "" }, [
        el("span", { html: t[2].indexOf("brand:") === 0 ? K.brand(t[2].slice(6)) : K.icon(t[2]) }), el("span", { text: t[1] }),
        t[0] === "messages" && state.unread && state.tab !== "messages" ? el("span", { class: "tab-badge" + (state.mentions ? " mention" : ""), text: state.mentions ? "@" + state.mentions : String(state.unread), title: state.unread + " unread" + (state.mentions ? ", " + state.mentions + " mentioning you" : "") }) : null,
      ]);
      b.addEventListener("click", function () { setTab(t[0]); });
      return b;
    }));
    var taskView = ["board", "list", "timeline", "calendar"].indexOf(state.tab) > -1;
    if (state.tab !== "messages" && window.KowariMessages) window.KowariMessages.leave();
    if (state.tab !== "notes" && window.KowariNotes) window.KowariNotes.leave();
    if (state.tab !== "code" && window.KowariCode) window.KowariCode.leave();
    var f = state.filters;
    var bar = el("div", { class: "pw-toolbar" }, [tabs]);
    if (!taskView) return bar;
    var search = el("input", { type: "search", placeholder: "Filter tasks", value: f.q, "aria-label": "Filter tasks", "data-filter": "1" });
    var timer;
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { f.q = search.value; drawView(); }, 150); });
    var sel = function (label, key, options) {
      var s = el("select", { class: "pw-filter", "aria-label": label }, [el("option", { value: "", text: label })].concat(options.map(function (o) {
        var opt = el("option", { value: o[0], text: o[1] });
        if (f[key] === o[0]) opt.selected = true;
        return opt;
      })));
      if (f[key]) s.classList.add("on");
      s.addEventListener("change", function () { f[key] = s.value; s.classList.toggle("on", !!s.value); drawView(); });
      return s;
    };
    var mine = el("button", { type: "button", class: "track-chip" + (f.mine ? " on" : ""), "aria-pressed": String(f.mine), text: "My tasks" });
    mine.addEventListener("click", function () { f.mine = !f.mine; mine.classList.toggle("on", f.mine); mine.setAttribute("aria-pressed", String(f.mine)); drawView(); });
    bar.append(el("div", { class: "pw-filters" }, [
      el("label", { class: "input pw-search" }, [el("span", { html: K.icon("search") }), search, el("kbd", { class: "kbd-hint", text: "/", title: "Press / to filter" })]),
      state.tab === "board" ? (function () {
        var s2 = el("select", { class: "pw-filter pw-sort", "aria-label": "Sort cards" }, [["manual", "Manual order"], ["due", "Due date"], ["priority", "Priority"], ["updated", "Recently updated"]].map(function (o) {
          var opt = el("option", { value: o[0], text: o[1] });
          if (state.boardSort === o[0]) opt.selected = true;
          return opt;
        }));
        s2.addEventListener("change", function () { state.boardSort = s2.value; drawView(); });
        return el("label", { class: "pw-sort-wrap", title: "Sort cards" }, [el("span", { html: K.icon("sort") }), s2]);
      })() : null,
      sel("Anyone", "assignee", state.data.people.map(function (p) { return [p.email, p.name]; }).concat([["none", "Unassigned"]])),
      sel("Any priority", "priority", ["urgent", "high", "medium", "low"].map(function (p) { return [p, PRIORITY[p]]; })),
      state.data.labels.length ? sel("Any label", "label", state.data.labels.map(function (l) { return [l, l]; })) : null,
      mine,
    ]));
    return bar;
  }

  var viewEl = el("div", { class: "pw-view" });
  function setTab(tab) {
    state.tab = tab;
    try { history.replaceState(null, "", "?id=" + encodeURIComponent(id) + (tab === "overview" ? "" : "#" + tab)); } catch (e) {}
    redraw();
  }

  function redraw() {
    if (!state.work || !state.data) return;
    var scroll = viewEl.querySelector(".tl-scroll");
    var keepScroll = scroll ? scroll.scrollLeft : null;
    page.replaceChildren(header(), toolbar(), viewEl);
    // Messages need the whole screen: a compact header so the conversation and composer fit
    page.classList.toggle("compact", state.tab === "messages" || state.tab === "notes");
    drawView();
    if (keepScroll !== null) { var s = viewEl.querySelector(".tl-scroll"); if (s) s.scrollLeft = keepScroll; }
    if (state.drawerTask) refreshDrawer();
  }

  function drawView() {
    var V = window.KowariProjectViews;
    var tasks = visibleTasks();
    if (state.tab === "overview") return drawOverview();
    if (state.tab === "workspace") return viewEl.replaceChildren(workspace());
    if (state.tab === "messages") return viewEl.replaceChildren(window.KowariMessages.view(ctx));
    if (state.tab === "notes") return viewEl.replaceChildren(window.KowariNotes.view(ctx));
    if (state.tab === "code") return viewEl.replaceChildren(window.KowariCode.view(ctx));
    viewEl.replaceChildren(V[state.tab](tasks, ctx));
  }

  // ---------- quick create ----------
  function quickCreate(defaults) {
    defaults = defaults || {};
    var overlay = el("div", { class: "modal-backdrop" });
    var title = el("input", { type: "text", placeholder: "What needs doing?", maxlength: "200", "aria-label": "Task title" });
    var due = el("input", { type: "date", value: defaults.dueDate || "", "aria-label": "Due date" });
    var who = el("select", { "aria-label": "Assignee" }, [el("option", { value: "", text: "Unassigned" })].concat(state.data.people.map(function (p) {
      var o = el("option", { value: p.email, text: p.name });
      if (p.email === (defaults.assigneeEmail || (state.me && state.me.email))) o.selected = true;
      return o;
    })));
    var prio = el("select", { "aria-label": "Priority" }, Object.keys(PRIORITY).map(function (k) { return el("option", { value: k, text: PRIORITY[k] }); }));
    var ms = el("select", { "aria-label": "Milestone" }, [el("option", { value: "", text: "No milestone" })].concat(state.data.milestones.map(function (m) { return el("option", { value: m.id, text: m.title }); })));
    var save = el("button", { type: "submit", class: "btn btn-primary btn-sm", text: "Create task" });
    var form = el("form", { class: "modal quick-task", role: "dialog", "aria-modal": "true", "aria-label": "New task" }, [
      el("div", { class: "modal-head" }, [el("div", {}, [el("h2", { text: "New task" })]), el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
      el("label", { class: "input quick-title" }, [title]),
      el("div", { class: "quick-grid" }, [
        el("label", { class: "field" }, [el("span", { class: "field-label", text: "Assignee" }), who]),
        el("label", { class: "field" }, [el("span", { class: "field-label", text: "Due" }), due]),
        el("label", { class: "field" }, [el("span", { class: "field-label", text: "Priority" }), prio]),
        state.data.milestones.length ? el("label", { class: "field" }, [el("span", { class: "field-label", text: "Milestone" }), ms]) : null,
      ]),
      el("div", { class: "card-actions" }, [el("span", { class: "spacer" }), save]),
    ]);
    function close() { overlay.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!title.value.trim()) { title.focus(); return; }
      save.disabled = true;
      var t = await createTask({ title: title.value, dueDate: due.value || undefined, assigneeEmail: who.value || undefined, priority: prio.value, milestoneId: ms.value || undefined, status: defaults.status || "todo" });
      if (t) { close(); K.toast("Task added"); } else save.disabled = false;
    });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.addEventListener("keydown", onKey);
    overlay.append(form);
    document.body.append(overlay);
    title.focus();
  }

  // ---------- the task side panel (Loopo drawer) ----------
  var drawer = null;
  function closeDrawer() {
    if (!drawer) return;
    drawer.classList.remove("open");
    var d = drawer;
    setTimeout(function () { d.remove(); }, 200);
    drawer = null;
    state.drawerTask = null;
    document.removeEventListener("keydown", drawerKeys);
    try { var u = new URL(location.href); u.searchParams.delete("task"); history.replaceState(null, "", u); } catch (e) {}
  }
  function drawerKeys(e) { if (e.key === "Escape" && !e.target.closest("input, textarea, select")) closeDrawer(); }

  async function openTask(taskId) {
    state.drawerTask = taskId;
    if (!drawer) {
      drawer = el("div", { class: "drawer-layer" }, [el("div", { class: "drawer-scrim" }), el("aside", { class: "drawer", role: "dialog", "aria-modal": "false", "aria-label": "Task details" })]);
      drawer.firstChild.addEventListener("click", closeDrawer);
      document.body.append(drawer);
      requestAnimationFrame(function () { drawer.classList.add("open"); });
      document.addEventListener("keydown", drawerKeys);
    }
    try { var u = new URL(location.href); u.searchParams.set("task", taskId); history.replaceState(null, "", u); } catch (e) {}
    drawer.querySelector(".drawer").replaceChildren(el("p", { class: "muted drawer-loading", text: "Loading…" }));
    try {
      state.drawerData = await api("/api/tasks/" + encodeURIComponent(taskId));
      var t = findTask(taskId);
      if (t) Object.assign(t, state.drawerData.task);
      renderDrawer();
    } catch (err) {
      drawer.querySelector(".drawer").replaceChildren(el("p", { class: "muted drawer-loading", text: err.message }));
    }
  }
  function refreshDrawer() {
    if (!drawer || !state.drawerData) return;
    var t = findTask(state.drawerTask);
    if (!t) return closeDrawer();
    state.drawerData.task = t;
    // Don't redraw under someone typing
    if (drawer.contains(document.activeElement) && document.activeElement.matches("input, textarea, [contenteditable]")) return;
    renderDrawer();
  }

  var KIND_TEXT = {
    created: function () { return "created this task"; },
    status: function (d) { return "moved it to " + (STATUS_LABEL[d.to] || d.to); },
    completed: function () { return "marked it done"; },
    assigned: function (d) { return d.to ? "assigned it to " + d.to : "unassigned it"; },
    due: function (d) { return d.to ? "set the due date to " + short(d.to) : "removed the due date"; },
    renamed: function (d) { return "renamed it from “" + d.from + "”"; },
    priority: function (d) { return "set priority to " + (PRIORITY[d.to] || d.to); },
    commented: function () { return "commented"; },
    deleted: function (d) { return "deleted “" + d.title + "”"; },
  };
  var KIND_ICON = { created: "plus", status: "arrow", completed: "check", assigned: "users", due: "cal", renamed: "doc", priority: "star", commented: "chat", deleted: "trash" };

  function renderDrawer() {
    var d = state.drawerData;
    var t = d.task;
    var panel = drawer.querySelector(".drawer");
    var save = function (patch) { return updateTask(t.id, patch); };

    var check = el("button", { type: "button", class: "drawer-check" + (t.status === "done" ? " on" : ""), "aria-pressed": String(t.status === "done"), title: t.status === "done" ? "Mark as not done" : "Mark as done", html: K.icon("check") });
    check.addEventListener("click", function () { save({ status: t.status === "done" ? "doing" : "done" }); });
    var title = el("textarea", { class: "drawer-title", rows: "1", "aria-label": "Task title", maxlength: "200" });
    title.value = t.title;
    var fit = function (ta) { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };
    title.addEventListener("input", function () { fit(title); });
    title.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); title.blur(); } });
    title.addEventListener("blur", function () { var v = title.value.trim(); if (v && v !== t.title) save({ title: v }); else title.value = t.title; });
    var del = el("button", { type: "button", class: "icon-btn", "aria-label": "Delete task", title: "Delete task", html: K.icon("trash") });
    del.addEventListener("click", function () {
      if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.classList.add("danger"); del.title = "Click again to delete"; K.toast("Click the bin again to delete this task"); setTimeout(function () { del.dataset.sure = ""; del.classList.remove("danger"); }, 3000); return; }
      deleteTask(t.id);
    });
    var copy = el("button", { type: "button", class: "icon-btn", "aria-label": "Copy link to this task", title: "Copy link", html: K.icon("link") });
    copy.addEventListener("click", function () { navigator.clipboard.writeText(location.origin + "/project?id=" + encodeURIComponent(id) + "&task=" + encodeURIComponent(t.id)).then(function () { K.toast("Link copied"); }); });
    var closeBtn = el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x") });
    closeBtn.addEventListener("click", closeDrawer);

    // Three mini stat cards, as in Loopo's drawers
    var due = relDue(t.dueDate, t.status);
    var doneItems = t.checklist.filter(function (c) { return c.done; }).length;
    var stat = function (label, value, note, extra) {
      return el("div", { class: "mini-stat" }, [el("span", { class: "mini-label", text: label }), el("div", { class: "mini-row" }, [el("b", { text: value }), extra || null]), el("span", { class: "mini-note", text: note })]);
    };
    var pills = function (on, total) { return el("span", { class: "mini-pills" }, Array.from({ length: Math.max(total, 1) }, function (_, i) { return el("i", { class: i < on ? "on" : "" }); })); };
    var stats = el("div", { class: "mini-stats" }, [
      stat("Status", STATUS_LABEL[t.status], t.completedAt ? "Done " + ago(t.completedAt) : t.startedAt ? "Started " + ago(t.startedAt) : "Not started", statusDot(t.status)),
      stat("Due", due ? due.text : "–", due ? (t.status === "done" ? "Finished" : due.days < 0 ? -due.days + " days late" : due.days === 0 ? "Due today" : "In " + due.days + " days") : "No deadline"),
      stat("Checklist", t.checklist.length ? doneItems + "/" + t.checklist.length : "–", t.checklist.length ? Math.round((doneItems / t.checklist.length) * 100) + "% complete" : "No items", t.checklist.length ? pills(doneItems, Math.min(t.checklist.length, 12)) : null),
    ]);

    // Details: key/value rows
    var select = function (label, value, options, onChange) {
      var s = el("select", { class: "drawer-select", "aria-label": label }, options.map(function (o) {
        var opt = el("option", { value: o[0], text: o[1] });
        if ((value || "") === o[0]) opt.selected = true;
        return opt;
      }));
      s.addEventListener("change", function () { onChange(s.value); });
      return s;
    };
    var labelsWrap = el("div", { class: "drawer-labels" }, t.labels.map(function (l) {
      var chip = labelChip(l);
      var x = el("button", { type: "button", class: "chip-x", "aria-label": "Remove label " + l, html: K.icon("x") });
      x.addEventListener("click", function () { save({ labels: t.labels.filter(function (o) { return o !== l; }) }); });
      chip.append(x);
      return chip;
    }));
    var addLabel = el("input", { class: "label-input", placeholder: "+ Label", list: "pw-label-list", "aria-label": "Add a label", maxlength: "30" });
    addLabel.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && addLabel.value.trim()) { e.preventDefault(); save({ labels: t.labels.concat([addLabel.value.trim()]) }); addLabel.value = ""; }
    });
    labelsWrap.append(addLabel, el("datalist", { id: "pw-label-list" }, state.data.labels.map(function (l) { return el("option", { value: l }); })));
    var row = function (label, control) { return el("div", { class: "drawer-row" }, [el("span", { class: "drawer-key", text: label }), el("div", { class: "drawer-val" }, [control])]); };
    var details = el("section", { class: "drawer-section" }, [
      el("h3", { class: "drawer-h", text: "Details" }),
      row("Status", select("Status", t.status, STATUS.map(function (s) { return [s.id, s.label]; }), function (v) { save({ status: v }); })),
      row("Assignee", el("div", { class: "drawer-assignee" }, [avatar(t.assigneeEmail, "xs"), select("Assignee", t.assigneeEmail, [["", "Unassigned"]].concat(state.data.people.map(function (p) { return [p.email, p.name]; })), function (v) { save({ assigneeEmail: v || null }); })])),
      row("Priority", select("Priority", t.priority, Object.keys(PRIORITY).map(function (k) { return [k, PRIORITY[k]]; }), function (v) { save({ priority: v }); })),
      row("Milestone", select("Milestone", t.milestoneId, [["", "None"]].concat(state.data.milestones.map(function (m) { return [m.id, m.title]; })), function (v) { save({ milestoneId: v || null }); })),
      row("Dates", dateRangeButton(t)),
      row("Due", dueButton(t, "drawer-select")),
      row("Labels", labelsWrap),
    ]);

    // Description
    var desc = el("textarea", { class: "drawer-desc", rows: "3", placeholder: "Add details, links or acceptance criteria…", "aria-label": "Description" });
    desc.value = t.description;
    desc.addEventListener("input", function () { fit(desc); });
    desc.addEventListener("blur", function () { if (desc.value !== t.description) save({ description: desc.value }); });

    // Checklist
    var saveList = function (list) { save({ checklist: list }); };
    var items = el("ul", { class: "checklist" }, t.checklist.map(function (c, i) {
      var box = el("input", { type: "checkbox", "aria-label": c.text });
      box.checked = c.done;
      box.addEventListener("change", function () { var list = t.checklist.map(function (x) { return Object.assign({}, x); }); list[i].done = box.checked; saveList(list); });
      var rm = el("button", { type: "button", class: "chip-x", "aria-label": "Remove " + c.text, html: K.icon("x") });
      rm.addEventListener("click", function () { saveList(t.checklist.filter(function (_, k) { return k !== i; })); });
      return el("li", { class: c.done ? "done" : "" }, [el("label", {}, [box, el("span", { text: c.text })]), rm]);
    }));
    var addItem = el("input", { class: "checklist-add", placeholder: "Add an item and press Enter", "aria-label": "Add a checklist item", maxlength: "200" });
    addItem.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && addItem.value.trim()) { e.preventDefault(); saveList(t.checklist.concat([{ text: addItem.value.trim(), done: false }])); addItem.value = ""; setTimeout(function () { var n = drawer && drawer.querySelector(".checklist-add"); if (n) n.focus(); }, 60); }
    });

    // Activity and comments, newest last, with the composer at the bottom
    var timeline = d.activity.filter(function (a) { return a.kind !== "commented"; }).map(function (a) { return { at: a.at, a: a }; })
      .concat(d.comments.map(function (c) { return { at: c.createdAt, c: c }; }))
      .sort(function (x, y) { return x.at - y.at; });
    var feed = el("ol", { class: "drawer-feed" }, timeline.map(function (e) {
      if (e.c) {
        return el("li", { class: "feed-comment" }, [
          el("div", { class: "feed-rail" }, [e.c.avatar ? K.avatarEl(e.c.avatar, e.c.name, "xs") : el("span", { class: "feed-icon", html: K.icon("chat") }), el("span", { class: "feed-line" })]),
          el("div", { class: "feed-body" }, [el("div", {}, [el("b", { text: e.c.name }), el("span", { class: "muted small", text: " · " + ago(e.c.createdAt) })]), el("p", { class: "feed-text", text: e.c.body })]),
        ]);
      }
      var a = e.a;
      return el("li", {}, [
        el("div", { class: "feed-rail" }, [el("span", { class: "feed-icon k-" + a.kind, html: K.icon(KIND_ICON[a.kind] || "dot") }), el("span", { class: "feed-line" })]),
        el("div", { class: "feed-body" }, [el("p", {}, [el("b", { text: a.actor }), " " + (KIND_TEXT[a.kind] ? KIND_TEXT[a.kind](a.detail) : a.kind)]), el("span", { class: "muted small", text: ago(a.at) })]),
      ]);
    }));
    var composer = el("textarea", { class: "composer-input", rows: "2", placeholder: "Write a comment…", "aria-label": "Write a comment", maxlength: "4000" });
    var send = el("button", { type: "button", class: "btn btn-primary btn-sm send-comment", "aria-label": "Send comment", html: K.icon("arrow") });
    var post = async function () {
      var body = composer.value.trim();
      if (!body) return;
      send.disabled = true;
      try {
        var res = await api("/api/tasks/" + encodeURIComponent(t.id) + "/comments", { method: "POST", body: { body: body } });
        d.comments.push(res.comment);
        t.comments = (t.comments || 0) + 1;
        composer.value = "";
        renderDrawer();
        var f = drawer.querySelector(".drawer-body");
        f.scrollTop = f.scrollHeight;
      } catch (err) { K.toast(err.message); send.disabled = false; }
    };
    send.addEventListener("click", post);
    composer.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); post(); } });

    panel.replaceChildren(
      el("div", { class: "drawer-head" }, [check, title, el("div", { class: "drawer-tools" }, [copy, del, closeBtn])]),
      el("div", { class: "drawer-body" }, [
        stats, details,
        el("section", { class: "drawer-section" }, [el("h3", { class: "drawer-h", text: "Description" }), desc]),
        el("section", { class: "drawer-section" }, [el("h3", { class: "drawer-h" }, ["Checklist", t.checklist.length ? el("span", { class: "muted", text: " " + doneItems + "/" + t.checklist.length }) : null]), items, addItem]),
        el("hr", { class: "drawer-hr" }),
        el("section", { class: "drawer-section" }, [el("h3", { class: "drawer-h", text: "Activity" }), feed]),
      ]),
      el("div", { class: "drawer-composer" }, [composer, send]),
    );
    fit(title);
    requestAnimationFrame(function () { fit(title); fit(desc); });
  }

  // Date pickers (Loopo reschedule and date-range popovers)
  function dueButton(t, cls) {
    var due = relDue(t.dueDate, t.status);
    var b = el("button", { type: "button", class: (cls || "") + " date-btn" + (due ? " " + due.cls : ""), "aria-label": "Due date: " + (t.dueDate ? short(t.dueDate) : "none") + ". Change" }, [el("span", { html: K.icon("cal") }), el("span", { text: t.dueDate ? parseDay(t.dueDate).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) + (due && due.cls === "overdue" ? " · late" : "") : "Set a due date" })]);
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      window.KowariDatePick.single(b, { value: t.dueDate, title: "Due date", note: t.title, applyLabel: t.dueDate ? "Reschedule" : "Set due date", onPick: function (d) {
        var patch = { dueDate: d };
        if (d && t.startDate && t.startDate > d) patch.startDate = d;
        updateTask(t.id, patch);
      } });
    });
    return b;
  }
  function dateRangeButton(t) {
    var label = t.startDate && t.dueDate ? short(t.startDate) + " → " + short(t.dueDate) + " · " + (daysBetween(t.startDate, t.dueDate) + 1) + " days" : t.startDate ? "From " + short(t.startDate) : t.dueDate ? "Until " + short(t.dueDate) : "Schedule…";
    var b = el("button", { type: "button", class: "drawer-select date-btn", "aria-label": "Start and due dates: " + label + ". Change" }, [el("span", { html: K.icon("gantt") }), el("span", { text: label })]);
    b.addEventListener("click", function () {
      window.KowariDatePick.range(b, { start: t.startDate, end: t.dueDate, title: "Task dates", onApply: function (start, end) { updateTask(t.id, { startDate: start, dueDate: end }); } });
    });
    return b;
  }

  // "/" focuses the task filter, as in Loopo's tools bar
  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    var f = document.querySelector("[data-filter]");
    if (f) { e.preventDefault(); f.focus(); }
  });

  // ---------- overview ----------
  async function drawOverview() {
    if (!state.insights) {
      viewEl.replaceChildren(el("p", { class: "muted loading-line", text: "Loading…" }));
      try { state.insights = await api("/api/projects/" + encodeURIComponent(id) + "/insights"); }
      catch (err) { viewEl.replaceChildren(el("p", { class: "muted", text: err.message })); return; }
      if (state.tab !== "overview") return;
    }
    var overview = window.KowariProjectViews.overview(state.insights, ctx);
    // Supervisor feedback sits at the top of the overview when there is some
    if (window.KowariReviews) overview.prepend(window.KowariReviews.card(id));
    viewEl.replaceChildren(overview);
  }

  // ---------- docs & research (the workspace as before) ----------
  function card(title, action, children, cls) {
    return el("section", { class: "pw-card " + (cls || "") }, [el("div", { class: "pw-card-head" }, [el("h2", { text: title }), action || null])].concat(children));
  }
  function empty(text, link, label) {
    return el("p", { class: "muted small pw-empty" }, [text, link ? " " : "", link ? el("a", { href: link, text: label }) : null]);
  }
  function ideaSection(title, content) {
    if (!content || (Array.isArray(content) && !content.length)) return null;
    return el("div", { class: "idea-section" }, [el("h4", { text: title }), Array.isArray(content) ? el("ul", {}, content.map(function (c) { return el("li", { text: c }); })) : el("p", { text: content })]);
  }
  function workspace() {
    var data = state.work;
    var p = data.project;
    var idea = p.idea;
    var about = idea ? card("The idea", null, [
      el("div", { class: "pw-idea" }, [ideaSection("Problem", idea.problem), ideaSection("Gap in the research", idea.gap), ideaSection("Approach", idea.approach), ideaSection("What's new", idea.novelty), ideaSection("First steps", idea.steps), ideaSection("Risks", idea.risks)]),
      idea.questions && idea.questions.length ? el("div", { class: "idea-section questions" }, [el("h4", { text: "Questions to settle with your supervisor" }), el("ul", {}, idea.questions.map(function (q) { return el("li", { text: q }); }))]) : null,
    ], "pw-wide") : (p.description ? card("About", null, [el("p", { class: "pw-desc", text: p.description })], "pw-wide") : null);
    var docs = card("Documents", el("a", { class: "btn btn-ghost btn-sm", href: "/documents", text: "New document" }), [
      data.documents.length ? el("div", { class: "pw-list" }, data.documents.map(function (d) {
        return el("a", { class: "pw-row", href: "/doc?id=" + encodeURIComponent(d.id) }, [
          el("span", { class: "doc-icon", html: K.fileIcon("document", 28) }),
          el("span", { class: "doc-text" }, [el("b", { text: d.title }), el("span", { class: "muted", text: "Edited " + when(d.updatedAt) + (d.lastEditedBy ? " by " + d.lastEditedBy : "") })]),
        ]);
      })) : empty("No documents yet.", "/documents", "Start one"),
    ]);
    var items = [];
    data.collections.forEach(function (c) { c.items.forEach(function (it) { items.push(it); }); });
    var papers = items.filter(function (it) { return it.kind !== "dataset"; });
    var datasets = items.filter(function (it) { return it.kind === "dataset"; });
    var evidence = card("Papers and datasets", data.collections.some(function (c) { return c.mine; }) ? el("a", { class: "btn btn-ghost btn-sm", href: "/library", text: "Open library" }) : null, [
      papers.length ? el("ol", { class: "pw-papers" }, papers.map(function (it) {
        var authors = (it.authors || []).map(function (a) { return typeof a === "string" ? a : a.name; }).filter(Boolean);
        return el("li", {}, [el("a", { href: "/paper?id=" + encodeURIComponent(it.id), text: it.title }), el("span", { class: "muted small", text: [authors.length > 2 ? authors[0] + " et al." : authors.join(", "), it.year, it.venue].filter(Boolean).join(" · ") })]);
      })) : empty("No papers collected yet.", "/research", "Search research"),
      datasets.length ? el("div", { class: "pw-datasets" }, [el("h4", { text: "Datasets" }), el("ul", {}, datasets.map(function (d) { return el("li", {}, [el("a", { href: "/dataset?id=" + encodeURIComponent(d.id), text: d.title }), el("span", { class: "muted small", text: " " + (d.sourceLabel || "") })]); }))]) : null,
    ]);
    var diagrams = card("Diagrams", el("a", { class: "btn btn-ghost btn-sm", href: "/resources", text: "New diagram" }), [
      data.diagrams.length ? el("div", { class: "pw-diagrams" }, data.diagrams.map(function (d) {
        return el("a", { class: "pw-diagram", href: "/diagram?id=" + encodeURIComponent(d.id) }, [d.hasPreview ? el("img", { src: "/api/diagrams/" + encodeURIComponent(d.id) + "/svg?v=" + d.updatedAt, alt: "", loading: "lazy" }) : el("span", { class: "muted small", text: "No preview" }), el("span", { text: d.title })]);
      })) : empty("No diagrams yet.", "/resources", "Draw one"),
    ]);
    var files = card("Files", el("a", { class: "btn btn-ghost btn-sm", href: "/documents", text: "Upload" }), [
      data.files.length ? el("div", { class: "pw-list" }, data.files.map(function (f) {
        return el("a", { class: "pw-row", href: "/file?id=" + encodeURIComponent(f.id) }, [el("span", { class: "doc-icon", html: K.fileIcon(f.kind, 28) }), el("span", { class: "doc-text" }, [el("b", { text: f.name }), el("span", { class: "muted", text: when(f.updatedAt) })])]);
      })) : empty("No files yet.", "/documents", "Upload a PDF or Word file"),
    ]);
    return el("div", { class: "pw-grid" }, [about, docs, evidence, diagrams, files].filter(Boolean));
  }

  // Shared with the views
  var ctx = {
    state: state, STATUS: STATUS, STATUS_LABEL: STATUS_LABEL, PRIORITY: PRIORITY,
    iso: iso, today: today, parseDay: parseDay, addDays: addDays, daysBetween: daysBetween, short: short, ago: ago, relDue: relDue,
    person: person, avatar: avatar, labelChip: labelChip, labelColor: labelColor, priorityIcon: priorityIcon, statusDot: statusDot,
    updateTask: updateTask, createTask: createTask, deleteTask: deleteTask, openTask: openTask, quickCreate: quickCreate, setTab: setTab, redraw: redraw, dueButton: dueButton,
    setUnread: function (n, mentions) { if (n !== state.unread || mentions !== state.mentions) { state.unread = n; state.mentions = mentions; var t = document.querySelector(".pw-tabs"); if (t) t.replaceWith(toolbar().querySelector(".pw-tabs")); } },
    findTask: findTask, projectId: function () { return id; },
  };

  if (!id) {
    page.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "No project selected" }), el("a", { href: "/projects", text: "Go to Projects" })]));
    return;
  }
  // Back/forward and links that change only the #view
  window.addEventListener("hashchange", function () {
    var tab = hashTab() || "overview";
    if (tab !== state.tab && TABS.some(function (t) { return t[0] === tab; })) { state.tab = tab; redraw(); }
  });
  Promise.all([K.user, api("/api/projects/" + encodeURIComponent(id) + "/overview"), api("/api/projects/" + encodeURIComponent(id) + "/tasks")]).then(function (r) {
    state.me = r[0];
    TABS = ALL_TABS.filter(function (t) { return !t[3] || K.can(t[3]); });
    if (!TABS.some(function (t) { return t[0] === state.tab; })) state.tab = "overview";
    state.work = r[1];
    state.data = r[2];
    document.title = r[1].project.title + " | Kowari";
    redraw();
    if (params.get("task")) openTask(params.get("task"));
    if (window.KowariMessages) window.KowariMessages.watch(ctx);
  }).catch(function (err) {
    page.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this project" }), err.message]));
  });
})();
