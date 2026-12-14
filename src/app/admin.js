// Admin dashboard: KPIs, daily trends, AI usage and cost (by purpose, model and person), users with
// drill-down, research runs and school moderation. Data from /api/admin/*; charts are plain SVG.
(function () {
  var K = window.Kowari;
  // The logo of the service a status check is about (GitHub, Hugging Face, Kaggle, OpenAI…), or nothing
  function statusMark(name, size) {
    var key = window.KowariBrands && window.KowariBrands.which(name);
    return key && ["github", "huggingface", "kaggle", "openai", "gemini", "claude"].indexOf(key) > -1 ? K.brand(key, size) : "";
  }
  var el = K.el;
  var view = document.getElementById("admin-view");
  var state = { tab: "overview", days: 30, overview: null, users: { q: "", sort: "recent", page: 0 } };

  // ---------- formatting ----------
  function num(n) {
    n = Number(n) || 0;
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "K";
    return n % 1 && Math.abs(n) < 10 ? n.toFixed(1) : String(Math.round(n));
  }
  function usd(n) {
    n = Number(n) || 0;
    if (n === 0) return "$0";
    if (n < 0.01) return "<$0.01";
    return "$" + (n < 100 ? n.toFixed(2) : Math.round(n).toLocaleString());
  }
  function ago(ms) {
    if (!ms) return "never";
    var s = (Date.now() - ms) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    if (s < 86400 * 30) return Math.floor(s / 86400) + " d ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function shortDate(iso) {
    return new Date(iso + "T00:00:00Z").toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
  }
  var PURPOSE = {
    coach: "Idea Coach", ideas: "Idea research", draft: "Proposal drafts", voice: "Voice input", ocr: "Scanned-PDF OCR", status: "Status checks",
  };
  var MODEL = {
    "@cf/zai-org/glm-4.7-flash": "GLM-4.7 Flash", "@cf/openai/gpt-oss-120b": "gpt-oss-120b",
    "@cf/google/gemma-4-26b-a4b-it": "Gemma 4 26B", "@cf/openai/whisper-large-v3-turbo": "Whisper large-v3 turbo",
  };
  var TRACK = { applied: "Applied", entrepreneurship: "Entrepreneurship", thesis: "Thesis" };
  var purposeName = function (p) { return PURPOSE[p] || (p ? p.replace(/^ideas:/, "Ideas: ") : "Other"); };
  var modelName = function (m) { return MODEL[m] || String(m || "").replace(/^@cf\//, ""); };

  // ---------- charts ----------
  var SVG = "http://www.w3.org/2000/svg";
  function svg(tag, attrs) {
    var node = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var steps = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * p >= v) return steps[i] * p;
    return 10 * p;
  }

  // A daily trend as a line with a soft area, a crosshair and a tooltip; the latest value labelled at the end
  function trend(series, opts) {
    var fmt = opts.format || num;
    var W = 560, H = 190, L = 40, R = 16, T = 14, B = 26;
    var max = niceMax(Math.max.apply(null, series.map(function (d) { return d.value; })));
    var x = function (i) { return L + (series.length < 2 ? 0 : (i * (W - L - R)) / (series.length - 1)); };
    var y = function (v) { return T + (1 - v / max) * (H - T - B); };
    var root = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "chart", role: "img", "aria-label": opts.title + ": " + series.length + " days" });
    [0, 0.5, 1].forEach(function (f) {
      var gy = y(max * f);
      root.append(svg("line", { x1: L, x2: W - R, y1: gy, y2: gy, class: "grid" }));
      var t = svg("text", { x: L - 8, y: gy + 4, class: "tick", "text-anchor": "end" });
      t.textContent = fmt(max * f);
      root.append(t);
    });
    var ticks = series.length > 60 ? [0, Math.floor(series.length / 2), series.length - 1] : [0, Math.floor(series.length / 3), Math.floor((2 * series.length) / 3), series.length - 1];
    ticks.forEach(function (i, k) {
      var t = svg("text", { x: x(i), y: H - 6, class: "tick", "text-anchor": k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle" });
      t.textContent = shortDate(series[i].date);
      root.append(t);
    });
    var pts = series.map(function (d, i) { return x(i) + "," + y(d.value); });
    root.append(svg("polygon", { points: x(0) + "," + y(0) + " " + pts.join(" ") + " " + x(series.length - 1) + "," + y(0), class: "area" }));
    root.append(svg("polyline", { points: pts.join(" "), class: "line" }));
    var last = series[series.length - 1];
    root.append(svg("circle", { cx: x(series.length - 1), cy: y(last.value), r: 4, class: "dot" }));

    // Hover: crosshair snaps to the nearest day
    var hair = svg("line", { y1: T, y2: H - B, class: "hair", visibility: "hidden" });
    var hoverDot = svg("circle", { r: 4, class: "dot", visibility: "hidden" });
    root.append(hair, hoverDot);
    var tip = el("div", { class: "chart-tip", hidden: true });
    var wrap = el("figure", { class: "chart-card" }, [
      el("figcaption", {}, [el("b", { text: opts.title }), el("span", { class: "chart-total", text: opts.total }), opts.note ? el("span", { class: "muted small", text: opts.note }) : null]),
      el("div", { class: "chart-plot" }, [root, tip]),
      table(["Date", opts.title], series.slice().reverse().filter(function (d) { return d.value; }).map(function (d) { return [shortDate(d.date), fmt(d.value)]; }), "Show as a table"),
    ]);
    function move(ev) {
      var box = root.getBoundingClientRect();
      var px = ((ev.clientX - box.left) / box.width) * W;
      var i = Math.max(0, Math.min(series.length - 1, Math.round(((px - L) / (W - L - R)) * (series.length - 1))));
      var d = series[i];
      hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); hair.setAttribute("visibility", "visible");
      hoverDot.setAttribute("cx", x(i)); hoverDot.setAttribute("cy", y(d.value)); hoverDot.setAttribute("visibility", "visible");
      tip.replaceChildren(el("b", { text: fmt(d.value) }), el("span", { text: shortDate(d.date) }));
      tip.hidden = false;
      var left = (x(i) / W) * box.width;
      tip.style.left = Math.min(Math.max(left, 50), box.width - 50) + "px";
      tip.style.top = (y(d.value) / H) * box.height - 8 + "px";
    }
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerleave", function () { tip.hidden = true; hair.setAttribute("visibility", "hidden"); hoverDot.setAttribute("visibility", "hidden"); });
    return wrap;
  }

  // Horizontal bars, largest first, value at the tip (for cost by purpose / model)
  function bars(rows, opts) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([0])) || 1;
    return el("figure", { class: "chart-card" }, [
      el("figcaption", {}, [el("b", { text: opts.title }), opts.total ? el("span", { class: "chart-total", text: opts.total }) : null]),
      rows.length ? el("div", { class: "hbars" }, rows.map(function (r) {
        var row = el("div", { class: "hbar", title: r.label + ": " + opts.format(r.value) + (r.detail ? " · " + r.detail : "") }, [
          el("span", { class: "hbar-label", text: r.label }),
          el("span", { class: "hbar-track" }, [el("span", { class: "hbar-fill", style: "width:" + Math.max(1.5, (r.value / max) * 100) + "%" })]),
          el("span", { class: "hbar-value", text: opts.format(r.value) }),
        ]);
        return row;
      })) : el("p", { class: "muted small", text: "Nothing in this period." }),
    ]);
  }

  function table(head, rows, summary) {
    var t = el("table", {}, [
      el("thead", {}, [el("tr", {}, head.map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", {}, rows.map(function (r) { return el("tr", {}, r.map(function (c) { return el("td", {}, [c instanceof Node ? c : String(c)]); })); })),
    ]);
    return summary ? el("details", { class: "data-table" }, [el("summary", { text: summary }), t]) : el("div", { class: "admin-table" }, [t]);
  }

  // ---------- KPI tiles ----------
  function delta(now, prev) {
    if (!prev && !now) return null;
    if (!prev) return { text: "new", dir: "up" };
    var d = (now - prev) / prev;
    if (Math.abs(d) < 0.005) return { text: "no change", dir: "flat" };
    return { text: (d > 0 ? "+" : "") + Math.round(d * 100) + "%", dir: d > 0 ? "up" : "down" };
  }
  function kpi(label, value, note, change) {
    return el("div", { class: "kpi" }, [
      el("div", { class: "kpi-head", text: label }),
      el("div", { class: "kpi-body" }, [
        el("div", { class: "kpi-value", text: value }),
        el("div", { class: "kpi-note" }, [change ? el("span", { class: "delta " + change.dir, text: change.text + " " }) : null, note]),
      ]),
    ]);
  }

  // ---------- data ----------
  async function loadOverview() {
    if (!state.overview || state.overview.range.days !== state.days) state.overview = await K.api("/api/admin/overview?days=" + state.days);
    return state.overview;
  }

  async function render() {
    var keep = view.firstChild && view.firstChild.classList && view.firstChild.classList.contains("admin-pane");
    if (keep) view.classList.add("refreshing");
    try {
      var pane = await TABS[state.tab]();
      pane.classList.add("admin-pane");
      view.replaceChildren(pane);
    } catch (err) {
      view.replaceChildren(el("p", { class: "muted", text: err.message || "Couldn't load the admin data." }));
    }
    view.classList.remove("refreshing");
  }

  var rangeLabel = function () { return state.days === 365 ? "in the last year" : "in the last " + state.days + " days"; };

  var TABS = {
    overview: async function () {
      var o = await loadOverview();
      var k = o.kpis;
      return el("div", {}, [
        el("section", { class: "kpis admin-kpis", "aria-label": "Totals" }, [
          kpi("People", num(k.users), num(k.newUsers) + " new " + rangeLabel() + " · " + num(k.onboarded) + " onboarded", delta(k.newUsers, k.newUsersPrev)),
          kpi("Active", num(k.active), "used Kowari " + rangeLabel()),
          kpi("Research runs", num(k.runs), num(k.ideas) + " ideas · " + num(k.chats) + " new idea chats", delta(k.runs, k.runsPrev)),
          kpi("AI cost", usd(k.aiCost), num(k.aiCalls) + " model calls · " + usd(k.aiCostAll) + " all time", delta(k.aiCost, k.aiCostPrev)),
        ]),
        el("section", { class: "kpis admin-kpis small-kpis", "aria-label": "Content" }, [
          kpi("Projects", num(k.projects), num(k.projectsFromIdeas) + " from the Idea Coach"),
          kpi("Ideas saved", num(k.saved), "liked or chosen"),
          kpi("Documents", num(k.documents), "proposals and reports"),
          kpi("Files and diagrams", num(k.files + k.diagrams), num(k.files) + " files · " + num(k.diagrams) + " diagrams"),
        ]),
        el("div", { class: "chart-grid" }, [
          trend(o.daily.signups, { title: "Sign-ups per day", total: num(k.newUsers) }),
          trend(o.daily.active, { title: "Active people per day", total: num(k.active), note: "signed in or used AI" }),
          trend(o.daily.runs, { title: "Research runs per day", total: num(k.runs) }),
          trend(o.daily.cost, { title: "AI cost per day", total: usd(k.aiCost), format: usd }),
        ]),
        el("div", { class: "chart-grid" }, [
          bars(o.byPurpose.map(function (r) { return { label: purposeName(r.purpose), value: r.cost || 0, detail: num(r.calls) + " calls" }; }), { title: "AI cost by feature", format: usd }),
          o.roles.length ? bars(o.roles.map(function (r) { return { label: r.role.charAt(0).toUpperCase() + r.role.slice(1), value: r.n }; }), { title: "Who's using Kowari", format: num }) : el("div"),
        ]),
      ]);
    },

    ai: async function () {
      var o = await loadOverview();
      var k = o.kpis;
      var perRun = k.runs ? (o.byPurpose.filter(function (r) { return r.purpose === "ideas"; })[0] || { cost: 0 }).cost / k.runs : 0;
      return el("div", {}, [
        el("section", { class: "kpis admin-kpis", "aria-label": "AI totals" }, [
          kpi("AI cost", usd(k.aiCost), rangeLabel(), delta(k.aiCost, k.aiCostPrev)),
          kpi("Model calls", num(k.aiCalls), num(k.aiCallsAll) + " all time"),
          kpi("Tokens", num(k.aiInput + k.aiOutput), num(k.aiInput) + " in · " + num(k.aiOutput) + " out"),
          kpi("Per research run", usd(perRun), "average cost of one idea search"),
        ]),
        el("div", { class: "chart-grid" }, [
          trend(o.daily.cost, { title: "AI cost per day", total: usd(k.aiCost), format: usd }),
          bars(o.byModel.map(function (r) { return { label: modelName(r.model), value: r.cost || 0, detail: num(r.calls) + " calls" }; }), { title: "Cost by model", format: usd }),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "By feature" }), el("p", { text: "What each part of Kowari spends on AI " + rangeLabel() + "." })])]),
          table(["Feature", "Calls", "Input tokens", "Output tokens", "Cost"], o.byPurpose.map(function (r) { return [purposeName(r.purpose), num(r.calls), num(r.input), num(r.output), usd(r.cost)]; })),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "By model" })])]),
          table(["Model", "Calls", "Input tokens", "Output tokens", "Cost"], o.byModel.map(function (r) { return [modelName(r.model), num(r.calls), num(r.input), num(r.output), usd(r.cost)]; })),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Top people by AI cost" }), el("p", { text: rangeLabel().replace(/^in/, "In") + "." })])]),
          o.topUsers.length ? table(["Person", "Calls", "Cost", "Last used"], o.topUsers.map(function (u) { return [personLink(u), num(u.calls), usd(u.cost), ago(u.last_at)]; })) : el("p", { class: "muted small", text: "No AI use in this period." }),
        ]),
      ]);
    },

    research: async function () {
      var o = await loadOverview();
      return el("section", { class: "card" }, [
        el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Latest research runs" }), el("p", { text: "Each run searches the literature, reads papers, finds gaps and writes ideas." })])]),
        o.recentRuns.length ? table(["When", "Person", "Chat", "Papers", "Gaps", "Ideas", "Time", "Chat cost"], o.recentRuns.map(function (r) {
          var s = r.stats || {};
          return [ago(r.at), personLink({ id: r.userId, name: r.userName }), (r.kind === "more" ? "More: " : "") + r.title, num(s.papers || 0) + (s.read ? " (" + s.read + " read)" : ""), num(r.gaps), num(r.ideas), r.ms ? Math.round(r.ms / 1000) + " s" : "", usd(r.chatCost)];
        })) : el("p", { class: "muted small", text: "No research runs yet." }),
      ]);
    },

    schools: async function () {
      var o = await loadOverview();
      return el("div", {}, [
        el("div", { class: "chart-grid" }, [
          bars(o.schools.map(function (s) { return { label: s.name, value: s.users, detail: s.country }; }), { title: "Schools with the most people", format: num }),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Schools people added" }), el("p", { text: "Added during onboarding when a school wasn't on the list. They show up for everyone, so fix names or remove spam." })])]),
          o.addedSchools.length ? table(["School", "Country", "People", "Added by", "When", ""], o.addedSchools.map(schoolRow)) : el("p", { class: "muted small", text: "Nobody has added a school yet." }),
        ]),
      ]);
    },

    agents: async function () {
      var d = await K.api("/api/admin/agents?days=" + state.days);
      var t = d.totals;
      return el("div", {}, [
        el("section", { class: "kpis admin-kpis" }, [
          kpi("Agent actions", num(t.calls), num(t.failed) + " failed · " + rangeLabel()),
          kpi("People using agents", num(t.people), rangeLabel()),
          kpi("Connections", num(t.apps + t.tokens), num(t.apps) + " apps · " + num(t.tokens) + " personal tokens"),
          kpi("Typical action", t.ms ? (t.ms / 1000).toFixed(1) + " s" : "–", "average time per tool call"),
        ]),
        el("div", { class: "chart-grid" }, [
          trend(d.daily, { title: "Agent actions per day", total: num(t.calls) }),
          bars(d.tools.slice(0, 12).map(function (r) { return { label: r.tool.replace(/_/g, " "), value: r.calls, detail: num(r.failed) + " failed" }; }), { title: "Most used tools", format: num }),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Who uses agents" })])]),
          d.people.length ? table(["Person", "Actions", "Last used"], d.people.map(function (p) { return [personLink(p), num(p.calls), ago(p.last_at)]; })) : el("p", { class: "muted small", text: "Nobody has connected an agent yet." }),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Apps and tokens" })])]),
          d.apps.length ? table(["Agent", "Connected with", "Actions"], d.apps.map(function (a) { return [agentName(a.name), a.kind === "personal" ? "Personal token" : "OAuth", num(a.calls)]; })) : el("p", { class: "muted small", text: "No agent activity in this period." }),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Latest actions" })])]),
          d.recent.length ? table(["When", "Person", "Agent", "Tool", "Result", "Time"], d.recent.map(function (r) { return [ago(r.created_at), r.name, r.agent ? agentName(r.agent) : "", r.tool.replace(/_/g, " "), r.ok ? "done" : "failed", r.ms ? r.ms + " ms" : ""]; })) : el("p", { class: "muted small", text: "No agent activity yet." }),
        ]),
      ]);
    },

    forms: async function () {
      var data = await K.api("/api/admin/forms");
      var create = el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "New form" });
      create.addEventListener("click", async function () {
        create.disabled = true;
        try {
          var res = await K.api("/api/admin/forms", { method: "POST", body: {} });
          location.href = "/form-builder?id=" + encodeURIComponent(res.id);
        } catch (err) { K.toast(err.message); create.disabled = false; }
      });
      var STATUS = { draft: ["Draft", "muted"], live: ["Live", "ok"], closed: ["Closed", "warn"] };
      var rows = data.forms.map(function (f) {
        var s = STATUS[f.status] || STATUS.draft;
        var who = f.audience.type === "schools" ? f.audience.schoolIds.length + " school" + (f.audience.schoolIds.length === 1 ? "" : "s") : "Everyone";
        if (f.audience.roles.length) who += " · " + f.audience.roles.join(", ");
        var tr = el("tr", { class: "row-link", tabindex: "0" }, [
          el("td", {}, [el("div", { class: "who-cell" }, [el("div", {}, [el("b", { text: f.title }), el("span", { class: "muted small", text: f.questions + " question" + (f.questions === 1 ? "" : "s") })])])]),
          el("td", {}, [el("span", { class: "pill " + s[1], text: s[0] })]),
          el("td", { text: who }),
          el("td", { text: num(f.reach) }),
          el("td", { text: num(f.responses) + (f.reach && f.status !== "draft" ? " (" + Math.round((f.responses / f.reach) * 100) + "%)" : "") }),
          el("td", { text: f.lastResponse ? ago(f.lastResponse) : "" }),
          el("td", { text: ago(f.updatedAt) }),
        ]);
        var open = function () { location.href = "/form-builder?id=" + encodeURIComponent(f.id) + (f.responses ? "#results" : ""); };
        tr.addEventListener("click", open);
        tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
        return tr;
      });
      return el("section", { class: "card" }, [
        el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Feedback forms" }), el("p", { text: "Build a form, send it to everyone or to people at particular schools, and read the answers." })]), create]),
        data.forms.length ? el("div", { class: "admin-table" }, [el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Form", "Status", "For", "Reach", "Responses", "Last response", "Edited"].map(function (h) { return el("th", { text: h }); }))]),
          el("tbody", {}, rows),
        ])]) : el("p", { class: "muted small", text: "No forms yet. Create one to ask people what they think." }),
      ]);
    },

    users: async function () {
      var u = state.users;
      var data = await K.api("/api/admin/users?days=" + state.days + "&sort=" + u.sort + "&page=" + u.page + (u.q ? "&q=" + encodeURIComponent(u.q) : ""));
      var search = el("input", { type: "search", placeholder: "Search name, email or school", value: u.q, "aria-label": "Search people" });
      var timer;
      search.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () { u.q = search.value.trim(); u.page = 0; render().then(function () { var s = view.querySelector("input[type=search]"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); }, 300);
      });
      var sort = el("select", { "aria-label": "Sort people" }, [["recent", "Newest"], ["active", "Last active"], ["cost", "AI cost"], ["name", "Name"]].map(function (o) {
        var opt = el("option", { value: o[0], text: o[1] });
        if (o[0] === u.sort) opt.selected = true;
        return opt;
      }));
      sort.addEventListener("change", function () { u.sort = sort.value; u.page = 0; render(); });
      var rows = data.users.map(function (p) {
        var tr = el("tr", { class: "row-link", tabindex: "0" }, [
          el("td", {}, [el("div", { class: "who-cell" }, [K.avatarEl(p.avatar, p.name, "avatar-sm"), el("div", {}, [el("b", { text: p.name }), el("span", { class: "muted small", text: p.email })])])]),
          el("td", { text: [p.role ? p.role.charAt(0).toUpperCase() + p.role.slice(1) : null, p.school].filter(Boolean).join(" · ") || (p.onboarded_at ? "" : "Not onboarded") }),
          el("td", { text: num(p.chats) }), el("td", { text: num(p.projects) }), el("td", { text: num(p.documents) }),
          el("td", { text: usd(p.cost), title: usd(p.cost_all) + " all time" }),
          el("td", { text: ago(p.last_seen_at) }), el("td", { text: ago(p.created_at) }),
        ]);
        var open = function () { openPerson(p.id); };
        tr.addEventListener("click", open);
        tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
        return tr;
      });
      var pager = el("div", { class: "pager" }, [
        u.page ? el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Previous", onclick: function () { u.page--; render(); } }) : null,
        data.more ? el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Next", onclick: function () { u.page++; render(); } }) : null,
      ]);
      return el("section", { class: "card" }, [
        el("div", { class: "admin-tools" }, [el("label", { class: "input admin-search" }, [el("span", { html: K.icon("search") }), search]), sort]),
        el("div", { class: "admin-table" }, [el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Person", "Role and school", "Idea chats", "Projects", "Docs", "AI cost (" + state.days + "d)", "Last active", "Joined"].map(function (h) { return el("th", { text: h }); }))]),
          el("tbody", {}, rows.length ? rows : [el("tr", {}, [el("td", { colspan: "8", class: "muted", text: "Nobody matches that search." })])]),
        ])]),
        pager,
      ]);
    },
  };

  // ---------- status: live checks of everything Kowari depends on ----------
  var STATE = { ok: "Working", warn: "Limited", fail: "Not working", off: "Not set up" };
  var statusReport = null;
  TABS.status = async function () {
    var pane = el("div", { class: "status-pane" });
    function draw(report, running) {
      var s = report ? report.summary : null;
      var head = el("section", { class: "card status-head" }, [
        el("div", { class: "card-head" }, [
          el("div", {}, [
            el("h2", { text: "Status" }),
            el("p", { text: "Every service Kowari depends on, checked live from where Kowari runs: a tiny real request to each (a search, a one-line compile, a five-token AI reply). Nothing is sent to anyone." }),
          ]),
          el("button", { type: "button", class: "btn btn-primary btn-sm", disabled: running || null, html: K.icon("arrow") + (running ? "Checking…" : report ? "Check again" : "Run checks"), onclick: function () { run(); } }),
        ]),
        report ? el("div", { class: "status-summary" }, ["ok", "warn", "fail", "off"].map(function (k) {
          return el("div", { class: "status-count s-" + k }, [el("b", { text: String(s[k]) }), el("span", { text: STATE[k] })]);
        })) : null,
        report ? el("p", { class: "muted small", text: "Checked " + new Date(report.checkedAt).toLocaleTimeString() + " in " + (report.ms / 1000).toFixed(1) + " s." }) : el("p", { class: "muted small", text: running ? "Running about 30 checks; the slowest take ~15 seconds." : "" }),
      ].filter(Boolean));
      var groups = [];
      (report ? report.checks : []).forEach(function (c) {
        var g = groups.filter(function (x) { return x.name === c.group; })[0];
        if (!g) groups.push(g = { name: c.group, items: [] });
        g.items.push(c);
      });
      pane.replaceChildren.apply(pane, [head].concat(groups.map(function (g) {
        var bad = g.items.filter(function (c) { return c.state === "fail"; }).length;
        return el("section", { class: "card status-group" }, [
          el("div", { class: "status-group-head" }, [el("h3", { class: "brand-title", html: statusMark(g.name, 16) }, [g.name]), el("span", { class: "muted small", text: bad ? bad + " not working" : g.items.length + " checked" })]),
          el("ul", { class: "status-list" }, g.items.map(function (c) {
            var again = el("button", { type: "button", class: "icon-btn", "aria-label": "Check " + c.name + " again", title: "Check again", html: K.icon("arrow") });
            again.addEventListener("click", function () { recheck(c.id, again); });
            return el("li", { class: "status-row s-" + c.state }, [
              el("span", { class: "status-dot", "aria-hidden": "true" }),
              el("div", { class: "status-text" }, [
                el("b", { class: "brand-title", html: statusMark(c.name, 14) }, [c.name]),
                el("span", { class: "muted small", text: c.detail }),
              ]),
              el("span", { class: "status-state", text: STATE[c.state] + (c.optional && c.state === "off" ? " (optional)" : "") }),
              el("span", { class: "status-ms muted small", text: c.ms >= 1000 ? (c.ms / 1000).toFixed(1) + " s" : c.ms + " ms" }),
              again,
            ]);
          })),
        ]);
      })));
    }
    function run() {
      draw(statusReport, true);
      K.api("/api/admin/status").then(function (r) { statusReport = r; draw(r, false); }).catch(function (e) { K.toast(e.message); draw(statusReport, false); });
    }
    function recheck(id, btn) {
      btn.disabled = true;
      btn.classList.add("spinning");
      K.api("/api/admin/status?only=" + encodeURIComponent(id)).then(function (r) {
        var fresh = r.checks[0];
        statusReport.checks = statusReport.checks.map(function (c) { return c.id === id ? fresh : c; });
        statusReport.summary = { ok: 0, warn: 0, fail: 0, off: 0 };
        statusReport.checks.forEach(function (c) { statusReport.summary[c.state]++; });
        draw(statusReport, false);
      }).catch(function (e) { K.toast(e.message); btn.disabled = false; btn.classList.remove("spinning"); });
    }
    if (statusReport) draw(statusReport, false);
    else run();
    return pane;
  };

  // ---------- roles and feature gating ----------
  var ROLE_NAMES = { student: "Student", postgraduate: "Postgraduate", supervisor: "Supervisor", researcher: "Researcher", other: "Other" };
  var GLOBAL = { roles: "Follow roles", on: "On for everyone", off: "Off for everyone" };
  var roleState = { role: "student", q: "" };

  // An accessible on/off switch
  function toggle(label, on, onChange, disabled) {
    var b = el("button", { type: "button", role: "switch", class: "switch" + (on ? " on" : ""), "aria-checked": String(on), "aria-label": label, disabled: disabled || null });
    b.addEventListener("click", function () {
      var next = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(next));
      b.classList.toggle("on", next);
      Promise.resolve(onChange(next)).catch(function (err) {
        b.setAttribute("aria-checked", String(!next)); b.classList.toggle("on", !next); K.toast(err.message);
      });
    });
    return b;
  }
  function segmented(label, options, value, onChange) {
    var wrap = el("div", { class: "range seg-sm", role: "radiogroup", "aria-label": label });
    Object.keys(options).forEach(function (k) {
      var b = el("button", { type: "button", role: "radio", "aria-checked": String(k === value), class: k === value ? "on" : "", "data-v": k, text: options[k] });
      b.addEventListener("click", function () {
        if (b.classList.contains("on")) return;
        var prev = wrap.querySelector(".on");
        wrap.querySelectorAll("button").forEach(function (o) { var on = o === b; o.classList.toggle("on", on); o.setAttribute("aria-checked", String(on)); });
        Promise.resolve(onChange(k)).catch(function (err) {
          K.toast(err.message);
          wrap.querySelectorAll("button").forEach(function (o) { var on = o === prev; o.classList.toggle("on", on); o.setAttribute("aria-checked", String(on)); });
        });
      });
      wrap.append(b);
    });
    return wrap;
  }
  function groupBy(features) {
    var groups = [];
    features.forEach(function (f) {
      var g = groups.filter(function (x) { return x.name === f.group; })[0];
      if (!g) groups.push(g = { name: f.group, items: [] });
      g.items.push(f);
    });
    return groups;
  }

  TABS.roles = async function () {
    var r = await K.api("/api/admin/roles");
    var role = roleState.role;
    var preset = r.presets[role];
    var enabledCount = function (rl) { return r.features.filter(function (f) { return r.presets[rl][f.id] && r.global[f.id] !== "off"; }).length; };

    var cards = el("div", { class: "role-cards", role: "tablist", "aria-label": "Roles" }, r.roles.map(function (rl) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(rl === role), class: "role-card" + (rl === role ? " on" : "") }, [
        el("b", { text: ROLE_NAMES[rl] || rl }),
        el("span", { class: "role-card-num", text: num(r.people[rl] || 0) }),
        el("span", { class: "muted small", text: (r.people[rl] === 1 ? "person" : "people") + " · " + enabledCount(rl) + "/" + r.features.length + " features" }),
      ]);
      b.addEventListener("click", function () { roleState.role = rl; roleState.q = ""; render(); });
      return b;
    }));

    // What this role can use
    var presetList = el("div", { class: "feature-list" }, groupBy(r.features).map(function (g) {
      return el("div", { class: "feature-group" }, [el("p", { class: "feature-group-name", text: g.name })].concat(g.items.map(function (f) {
        var forced = r.global[f.id] !== "roles";
        var differs = r.presets[role][f.id] !== r.defaults[role][f.id];
        return el("div", { class: "feature-row" + (forced ? " forced" : "") }, [
          el("div", { class: "feature-text" }, [
            el("b", { text: f.name }),
            el("span", { class: "muted small", text: f.description }),
            forced ? el("span", { class: "feature-note", text: r.global[f.id] === "on" ? "On for everyone right now" : "Off for everyone right now" }) : differs ? el("span", { class: "feature-note muted", text: "Changed from the default" }) : null,
          ]),
          toggle(f.name + " for " + ROLE_NAMES[role], preset[f.id], function (on) {
            return K.api("/api/admin/roles", { method: "PUT", body: { role: role, feature: f.id, enabled: on } }).then(function () {
              r.presets[role][f.id] = on;
              K.toast(f.name + (on ? " on" : " off") + " for " + (ROLE_NAMES[role] || role).toLowerCase() + "s");
            });
          }),
        ]);
      })));
    }));

    // People in this role
    var results = el("div", { class: "role-people" });
    var search = el("input", { type: "search", placeholder: "Search " + (ROLE_NAMES[role] || role).toLowerCase() + "s by name, email or school", value: roleState.q, "aria-label": "Search people" });
    var timer;
    function findPeople() {
      results.replaceChildren(el("p", { class: "muted small", text: "Searching…" }));
      K.api("/api/admin/users?role=" + role + "&sort=active&q=" + encodeURIComponent(roleState.q)).then(function (u) {
        if (!u.users.length) { results.replaceChildren(el("p", { class: "muted small", text: roleState.q ? "No one matches." : "No one has this role yet." })); return; }
        results.replaceChildren.apply(results, u.users.slice(0, 30).map(function (p) {
          var row = el("button", { type: "button", class: "role-person" }, [
            K.avatarEl(p.avatar, p.name, "sm"),
            el("span", { class: "role-person-who" }, [el("b", { text: p.name }), el("span", { class: "muted small", text: p.email + (p.school ? " · " + p.school : "") })]),
            el("span", { class: "role-person-go", text: "Access" }),
          ]);
          row.addEventListener("click", function () { openAccess(p.id); });
          return row;
        }).concat(u.more || u.users.length > 30 ? [el("p", { class: "muted small", text: "Showing the 30 most active. Search to narrow down." })] : []));
      }).catch(function (e) { results.replaceChildren(el("p", { class: "muted small", text: e.message })); });
    }
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { roleState.q = search.value.trim(); findPeople(); }, 250); });
    findPeople();

    // Switches that apply to everyone
    var globals = el("div", { class: "feature-list" }, groupBy(r.features).map(function (g) {
      return el("div", { class: "feature-group" }, [el("p", { class: "feature-group-name", text: g.name })].concat(g.items.map(function (f) {
        return el("div", { class: "feature-row" }, [
          el("div", { class: "feature-text" }, [el("b", { text: f.name }), el("span", { class: "muted small", text: f.description })]),
          segmented(f.name + " for everyone", GLOBAL, r.global[f.id], function (state) {
            return K.api("/api/admin/roles", { method: "PUT", body: { feature: f.id, state: state } }).then(function () {
              r.global[f.id] = state;
              K.toast(f.name + ": " + GLOBAL[state].toLowerCase());
            });
          }),
        ]);
      })));
    }));

    return el("div", { class: "roles-pane" }, [
      cards,
      el("div", { class: "roles-grid" }, [
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "What a " + (ROLE_NAMES[role] || role).toLowerCase() + " can use" }), el("p", { text: "Changes apply to everyone with this role within a minute. Admins always have everything." })])]),
          presetList,
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: (ROLE_NAMES[role] || role) + "s" }), el("p", { text: "Open someone to change their role or give them more (or less) access than their role allows." + (r.peopleWithExceptions ? " " + r.peopleWithExceptions + (r.peopleWithExceptions === 1 ? " person has" : " people have") + " exceptions." : "") })])]),
          el("label", { class: "input" }, [el("span", { html: K.icon("search") }), search]),
          results,
        ]),
      ]),
      el("section", { class: "card" }, [
        el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Feature switches for everyone" }), el("p", { text: "Roll a feature out to everyone at once, or switch it off for everyone (for example while it's being fixed). “Follow roles” uses the presets above and anyone's exceptions." })])]),
        globals,
      ]),
    ]);
  };

  // One person's access: their role, and an exception per feature
  async function openAccess(userId) {
    var overlay = el("div", { class: "modal-backdrop" });
    var panel = el("div", { class: "modal access-modal", role: "dialog", "aria-modal": "true", "aria-label": "Access" }, [el("p", { class: "muted", text: "Loading…" })]);
    overlay.append(panel);
    document.body.append(overlay);
    var changed = false;
    function close() { overlay.remove(); document.removeEventListener("keydown", onKey); if (changed) render(); }
    function onKey(e) { if (e.key === "Escape") close(); }
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.addEventListener("keydown", onKey);
    var meta = await K.api("/api/admin/roles");
    function draw(a) {
      var roleSel = el("select", { "aria-label": "Role" }, meta.roles.map(function (rl) { var o = el("option", { value: rl, text: ROLE_NAMES[rl] || rl }); if (rl === a.role) o.selected = true; return o; }));
      roleSel.addEventListener("change", function () {
        K.api("/api/admin/users/" + userId + "/access", { method: "PUT", body: { role: roleSel.value } }).then(function (next) { changed = true; K.toast(a.user.name + " is now a " + (ROLE_NAMES[next.role] || next.role).toLowerCase()); draw(Object.assign(next, { user: a.user })); }).catch(function (e) { K.toast(e.message); });
      });
      var rows = groupBy(meta.features).map(function (g) {
        return el("div", { class: "feature-group" }, [el("p", { class: "feature-group-name", text: g.name })].concat(g.items.map(function (f) {
          var value = f.id in a.overrides ? (a.overrides[f.id] ? "allow" : "block") : "inherit";
          return el("div", { class: "feature-row" }, [
            el("div", { class: "feature-text" }, [
              el("b", {}, [el("span", { class: "access-dot " + (a.features[f.id] ? "on" : "off"), "aria-hidden": "true" }), f.name]),
              el("span", { class: "muted small", text: (a.features[f.id] ? "Can use it" : "Can't use it") + " · " + a.why[f.id] }),
            ]),
            segmented(f.name + " for " + a.user.name, { block: "Block", inherit: "Role default", allow: "Allow" }, value, function (v) {
              return K.api("/api/admin/users/" + userId + "/access", { method: "PUT", body: { feature: f.id, value: v } }).then(function (next) { changed = true; draw(Object.assign(next, { user: a.user })); });
            }),
          ]);
        })));
      });
      var scroll = panel.querySelector(".access-body");
      var keep = scroll ? scroll.scrollTop : 0;
      panel.replaceChildren(
        el("div", { class: "modal-head" }, [
          el("div", {}, [el("h2", { text: a.user.name }), el("p", { class: "muted small", text: a.user.email })]),
          el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x"), onclick: close }),
        ]),
        el("div", { class: "access-body" }, [
          el("label", { class: "field access-role" }, [el("span", { class: "field-label", text: "Role" }), roleSel, el("span", { class: "muted small", text: "Their role sets what they can use by default. Exceptions below win over it, except features switched off for everyone." })]),
        ].concat(rows)),
      );
      panel.querySelector(".access-body").scrollTop = keep;
    }
    try { draw(await K.api("/api/admin/users/" + userId + "/access")); }
    catch (err) { panel.replaceChildren(el("p", { class: "muted", text: err.message })); }
  }

  // An agent's name with its app's logo
  function agentName(name) {
    return el("span", { class: "agent-name" }, [window.KowariAgents ? window.KowariAgents.tile(name, 20) : null, el("span", { text: name })]);
  }

  function personLink(u) {
    return el("button", { type: "button", class: "link-btn", text: u.name || "Unknown", onclick: function () { openPerson(u.id); } });
  }

  function schoolRow(s) {
    var edit = el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Edit" });
    var remove = el("button", { type: "button", class: "btn btn-ghost btn-sm danger-text", text: "Remove" });
    edit.addEventListener("click", function () {
      var name = el("input", { value: s.name, "aria-label": "School name" });
      var country = el("input", { value: s.country || "", "aria-label": "Country" });
      var save = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Save" });
      var cell = edit.parentNode;
      cell.replaceChildren(el("div", { class: "school-edit" }, [el("label", { class: "input" }, [name]), el("label", { class: "input" }, [country]), save]));
      name.focus();
      save.addEventListener("click", async function () {
        try {
          await K.api("/api/admin/schools/" + s.id, { method: "PATCH", body: { name: name.value, country: country.value } });
          K.toast("School updated");
          state.overview = null;
          render();
        } catch (err) { K.toast(err.message); }
      });
    });
    remove.addEventListener("click", async function () {
      if (remove.dataset.confirm !== "1") {
        remove.dataset.confirm = "1";
        remove.textContent = s.users ? "Remove? " + s.users + " lose it" : "Click to confirm";
        setTimeout(function () { remove.dataset.confirm = ""; remove.textContent = "Remove"; }, 4000);
        return;
      }
      try {
        await K.api("/api/admin/schools/" + s.id, { method: "DELETE" });
        K.toast("School removed");
        state.overview = null;
        render();
      } catch (err) { K.toast(err.message); }
    });
    return [s.name, s.country || "", num(s.users), s.added_by || "", ago(s.created_at), el("span", { class: "row-actions" }, [edit, remove])];
  }

  // ---------- one person ----------
  async function openPerson(id) {
    var overlay = el("div", { class: "modal-backdrop" });
    var panel = el("div", { class: "modal person-modal", role: "dialog", "aria-modal": "true", "aria-label": "Person details" }, [el("p", { class: "muted", text: "Loading…" })]);
    overlay.append(panel);
    function close() { overlay.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.addEventListener("keydown", onKey);
    document.body.append(overlay);
    try {
      var d = await K.api("/api/admin/users/" + encodeURIComponent(id));
      var u = d.user;
      var c = d.counts;
      var facts = [
        ["Role", u.role ? u.role.charAt(0).toUpperCase() + u.role.slice(1) + (u.role_other ? " (" + u.role_other + ")" : "") : "Not onboarded yet"],
        ["School", [u.school, u.country].filter(Boolean).join(", ")],
        ["Programme", [u.programme, u.level, u.graduation_year ? "graduating " + u.graduation_year : null].filter(Boolean).join(" · ")],
        ["Capstone stage", u.stage],
        ["Interests", (u.interests || []).join(", ")],
        ["Wants help with", (u.goals || []).join(", ")],
        ["Joined", new Date(u.created_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })],
        ["Last active", ago(u.last_seen_at)],
        ["Logins", num(c.sessions) + (c.lastLogin ? ", last " + ago(c.lastLogin) : "")],
      ].filter(function (f) { return f[1]; });
      panel.replaceChildren(
        el("div", { class: "modal-head" }, [
          el("div", { class: "who-cell" }, [K.avatarEl(u.avatar, u.name, "avatar-md"), el("div", {}, [el("h2", { text: u.name }), el("p", { class: "muted", text: u.email })])]),
          el("span", { class: "spacer" }),
          el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("lock") + "Manage access", onclick: function () { close(); openAccess(id); } }),
          el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x"), onclick: close }),
        ]),
        el("div", { class: "person-body" }, [
          el("section", { class: "kpis admin-kpis small-kpis" }, [
            kpi("AI cost", usd(d.ai.total), "all time"),
            kpi("Idea chats", num(d.chats.length), num(d.chats.reduce(function (a, x) { return a + x.runs; }, 0)) + " research runs"),
            kpi("Projects", num(d.projects.length), num(d.documents.length) + " documents"),
            kpi("Library", num(c.bookmarks), num(c.files) + " files · " + num(c.diagrams) + " diagrams"),
          ]),
          el("dl", { class: "facts" }, facts.reduce(function (a, f) { return a.concat([el("dt", { text: f[0] }), el("dd", { text: f[1] })]); }, [])),
          d.ai.total ? trend(d.ai.daily, { title: "AI cost per day (30 days)", total: usd(d.ai.daily.reduce(function (a, x) { return a + x.value; }, 0)), format: usd }) : null,
          d.ai.byPurpose.length ? bars(d.ai.byPurpose.map(function (r) { return { label: purposeName(r.purpose), value: r.cost || 0, detail: num(r.calls) + " calls" }; }), { title: "AI cost by feature", format: usd }) : null,
          d.chats.length ? el("section", {}, [el("h3", { text: "Idea chats" }), table(["Chat", "Track", "Status", "Runs", "Ideas", "Cost", "Updated"], d.chats.map(function (x) {
            return [x.title, (x.tracks || []).map(function (t) { return TRACK[t] || t; }).join(", "), x.status, num(x.runs), num(x.ideas), usd(x.cost), ago(x.updated_at)];
          }))]) : null,
          d.projects.length ? el("section", {}, [el("h3", { text: "Projects" }), table(["Project", "Track", "Created"], d.projects.map(function (x) { return [x.title, TRACK[x.track] || "", ago(x.created_at)]; }))]) : null,
          d.documents.length ? el("section", {}, [el("h3", { text: "Documents" }), table(["Document", "Template", "Updated"], d.documents.map(function (x) { return [x.title, x.template, ago(x.updated_at)]; }))]) : null,
        ]),
      );
    } catch (err) {
      panel.replaceChildren(el("p", { class: "muted", text: err.message }));
    }
  }

  // ---------- controls ----------
  document.querySelectorAll("[data-tab]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.tab = b.getAttribute("data-tab");
      document.querySelectorAll("[data-tab]").forEach(function (o) { o.setAttribute("aria-selected", String(o === b)); });
      try { history.replaceState(null, "", "#" + state.tab); } catch (e) {}
      render();
    });
  });
  document.querySelectorAll("[data-days]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.days = Number(b.getAttribute("data-days"));
      document.querySelectorAll("[data-days]").forEach(function (o) { o.classList.toggle("on", o === b); o.setAttribute("aria-pressed", String(o === b)); });
      render();
    });
  });
  var fromHash = location.hash.slice(1);
  if (TABS[fromHash]) {
    state.tab = fromHash;
    document.querySelectorAll("[data-tab]").forEach(function (o) { o.setAttribute("aria-selected", String(o.getAttribute("data-tab") === fromHash)); });
  }
  K.user.then(function (user) { if (user) render(); });
})();
