// The project's views: overview charts, board (kanban), list, timeline (Gantt) and calendar.
// Each takes the filtered tasks and the shared context from project.js and returns a node.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var SVG = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) {
    var n = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function text(x, y, value, attrs) {
    var t = svg("text", Object.assign({ x: x, y: y }, attrs || {}));
    t.textContent = value;
    return t;
  }
  var plural = function (n, word) { return n + " " + word + (n === 1 ? "" : "s"); };

  // ======================= Overview =======================
  function overview(ins, ctx) {
    var t = ins.totals;
    var kpi = function (label, value, note, cls) {
      return el("div", { class: "kpi " + (cls || "") }, [el("div", { class: "kpi-head", text: label }), el("div", { class: "kpi-body" }, [el("div", { class: "kpi-value", text: String(value) }), el("div", { class: "kpi-note", text: note })])]);
    };
    var nextMs = ins.milestones.filter(function (m) { return m.status !== "done" && m.dueDate; })[0];
    var root = el("div", { class: "pm-overview" }, [
      el("section", { class: "kpis" }, [
        kpi("Open tasks", t.open, plural(t.tasks, "task") + " in total"),
        kpi("Overdue", t.overdue, t.overdue ? "Past their due date" : "Nothing late", t.overdue ? "kpi-alert" : ""),
        kpi("Due this week", t.dueThisWeek, "In the next 7 days"),
        kpi("Done this week", t.doneThisWeek, nextMs ? "Next milestone: " + nextMs.title : "Keep going"),
      ]),
      el("div", { class: "pm-grid pm-grid-2-1" }, [chartCard("Progress over time", "Tasks planned vs. done, per day", burnup(ins.burnup)), chartCard("Task funnel", "How far tasks get, " + (t.tasks ? Math.round((ins.funnel[3].count / t.tasks) * 100) + "% done" : "no tasks yet"), funnel(ins.funnel))]),
      el("div", { class: "pm-grid pm-grid-3" }, [
        chartCard("Work by status", plural(t.tasks, "task") + " · " + Math.round(ins.progress * 100) + "% done", byStatus(ins.counts, ctx)),
        chartCard("Completed per week", "Last 12 weeks", capsules(ins.weekly)),
        chartCard("Coming up", "Next three weeks", upcoming(ins.upcoming, ctx)),
      ]),
      el("div", { class: "pm-grid pm-grid-3" }, [
        el("div", { class: "pm-stack" }, [
          chartCard("Finished on time", "Done tasks that had a due date", outcome(ins.delivery)),
          chartCard("Workload", "Open tasks per person", workload(ins.workload, ctx)),
        ]),
        chartCard("Milestones", ins.milestones.length ? ins.milestones.filter(function (m) { return m.status === "done"; }).length + " of " + ins.milestones.length + " done" : "None yet", milestones(ins.milestones, ctx)),
        el("div", { class: "pm-stack" }, [
          chartCard("Activity", "Updates per day, last 12 weeks", heatmap(ins.heatmap)),
          chartCard("Recent activity", "", recent(ins.recent, ctx)),
        ]),
      ]),
    ]);
    if (!t.tasks) {
      var start = el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "Add the first task" });
      start.addEventListener("click", function () { ctx.quickCreate(); });
      root.insertBefore(el("div", { class: "pm-empty-banner" }, [el("div", {}, [el("b", { text: "Plan the work" }), el("span", { class: "muted", text: "Break the project into tasks with owners and deadlines. The charts here fill in as the team works." })]), start]), root.firstChild);
    }
    return root;
  }

  function chartCard(title, sub, body) {
    return el("section", { class: "chart-card pm-card" }, [el("div", { class: "pm-card-head" }, [el("b", { text: title }), sub ? el("span", { class: "muted small", text: sub }) : null]), body]);
  }

  // Burn-up: two lines (planned scope, done), crosshair + tooltip, end labels, table view
  function burnup(series) {
    var W = 620, H = 210, L = 30, R = 64, T = 12, B = 24;
    if (series.length < 2) return el("p", { class: "muted small", text: "Charts appear after the first day of work." });
    var max = Math.max(4, Math.max.apply(null, series.map(function (d) { return d.scope; })));
    var step = max <= 8 ? 2 : max <= 20 ? 5 : max <= 50 ? 10 : 25;
    max = Math.ceil(max / step) * step;
    var x = function (i) { return L + (i * (W - L - R)) / (series.length - 1); };
    var y = function (v) { return T + (1 - v / max) * (H - T - B); };
    var root = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "chart", role: "img", "aria-label": "Tasks planned and done over time" });
    for (var v = 0; v <= max; v += step) {
      root.append(svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }), text(L - 6, y(v) + 4, String(v), { class: "tick", "text-anchor": "end" }));
    }
    [0, Math.floor((series.length - 1) / 2), series.length - 1].forEach(function (i, k) {
      root.append(text(x(i), H - 6, new Date(series[i].date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }), { class: "tick", "text-anchor": k === 0 ? "start" : k === 2 ? "end" : "middle" }));
    });
    var line = function (key) { return series.map(function (d, i) { return x(i) + "," + y(d[key]); }).join(" "); };
    root.append(svg("polygon", { points: x(0) + "," + y(0) + " " + line("done") + " " + x(series.length - 1) + "," + y(0), class: "area s1" }));
    root.append(svg("polyline", { points: line("scope"), class: "line s2" }), svg("polyline", { points: line("done"), class: "line s1" }));
    var last = series[series.length - 1];
    // End labels (nudged apart when they'd collide)
    var ys = y(last.scope), yd = y(last.done);
    if (Math.abs(ys - yd) < 14) { if (ys <= yd) { ys -= 7; yd += 7; } else { ys += 7; yd -= 7; } }
    root.append(svg("circle", { cx: x(series.length - 1), cy: y(last.scope), r: 4, class: "dot s2" }), svg("circle", { cx: x(series.length - 1), cy: y(last.done), r: 4, class: "dot s1" }));
    root.append(text(W - R + 10, ys + 4, last.scope + " planned", { class: "end-label" }), text(W - R + 10, yd + 4, last.done + " done", { class: "end-label" }));
    var hair = svg("line", { y1: T, y2: H - B, class: "hair", visibility: "hidden" });
    root.append(hair);
    var tip = el("div", { class: "chart-tip", hidden: true });
    root.addEventListener("pointermove", function (ev) {
      var box = root.getBoundingClientRect();
      var px = ((ev.clientX - box.left) / box.width) * W;
      var i = Math.max(0, Math.min(series.length - 1, Math.round(((px - L) / (W - L - R)) * (series.length - 1))));
      var d = series[i];
      hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); hair.setAttribute("visibility", "visible");
      tip.replaceChildren(
        el("span", { text: new Date(d.date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) }),
        el("span", { class: "tip-row" }, [el("i", { class: "key s1" }), el("b", { text: String(d.done) }), " done"]),
        el("span", { class: "tip-row" }, [el("i", { class: "key s2" }), el("b", { text: String(d.scope) }), " planned"]),
      );
      tip.hidden = false;
      tip.style.left = Math.min(Math.max((x(i) / W) * box.width, 60), box.width - 60) + "px";
      tip.style.top = "8px";
    });
    root.addEventListener("pointerleave", function () { tip.hidden = true; hair.setAttribute("visibility", "hidden"); });
    var rows = series.filter(function (d, i) { return i === series.length - 1 || d.done !== (series[i + 1] || {}).done || d.scope !== (series[i + 1] || {}).scope; }).slice(-30).reverse();
    return el("div", {}, [
      el("div", { class: "legend" }, [el("span", {}, [el("i", { class: "key s1" }), "Done"]), el("span", {}, [el("i", { class: "key s2" }), "Planned"])]),
      el("div", { class: "chart-plot" }, [root, tip]),
      el("details", { class: "data-table" }, [el("summary", { text: "Show as a table" }), el("table", {}, [
        el("thead", {}, [el("tr", {}, [el("th", { text: "Date" }), el("th", { text: "Planned" }), el("th", { text: "Done" })])]),
        el("tbody", {}, rows.map(function (d) { return el("tr", {}, [el("td", { text: d.date }), el("td", { text: String(d.scope) }), el("td", { text: String(d.done) })]); })),
      ])]),
    ]);
  }

  // Funnel, as Loopo's email funnel card: each stage a rounded trapezoid whose top edge is the stage's
  // share and whose bottom meets the next stage, centred, lighter as it narrows, the count inside
  var FUNNEL_FILL = [["#5596e3", "#2a78d6"], ["#7aaceb", "#5596e3"], ["#a3c6f2", "#86b5ee"], ["#c7dcf7", "#b3d0f4"]];
  function funnel(stages) {
    var W = 200, H = 54, R = 7;
    var top = stages[0].count || 1;
    var width = function (c) { return c ? Math.max(0.2, c / top) * (W - 2 * R) : 0; };
    return el("div", { class: "funnel" }, stages.map(function (s, i) {
      var prev = i ? stages[i - 1].count : null;
      var wt = width(s.count);
      var next = stages[i + 1];
      // The last stage tapers a little so the stack still reads as a funnel
      var wb = next ? Math.min(wt, Math.max(width(next.count), wt * 0.55)) : wt * 0.86;
      var cx = W / 2;
      var g = "fg" + i + Math.random().toString(36).slice(2, 7);
      var art = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "funnel-svg", role: "img", "aria-label": s.stage + ": " + s.count });
      if (s.count) {
        var pts = [[cx - wt / 2, R], [cx + wt / 2, R], [cx + wb / 2, H - R], [cx - wb / 2, H - R]].map(function (p) { return p[0] + "," + p[1]; }).join(" ");
        art.append(
          svg("defs", {}, [svg("linearGradient", { id: g, x1: "0", y1: "0", x2: "0", y2: "1" }, [svg("stop", { offset: "0", "stop-color": FUNNEL_FILL[i][0] }), svg("stop", { offset: "1", "stop-color": FUNNEL_FILL[i][1] })])]),
          // Rounded corners: the same shape stroked with a round join, in the same paint
          svg("polygon", { points: pts, fill: "url(#" + g + ")", stroke: "url(#" + g + ")", "stroke-width": 2 * R, "stroke-linejoin": "round" }),
          text(cx, H / 2 + 5, String(s.count), { class: "funnel-value" + (i >= 2 ? " dark" : ""), "text-anchor": "middle" })
        );
      } else art.append(svg("rect", { x: cx - 30, y: 4, width: 60, height: H - 8, rx: R, class: "funnel-empty" }), text(cx, H / 2 + 5, "0", { class: "funnel-value dark", "text-anchor": "middle" }));
      return el("div", { class: "funnel-row" }, [
        el("div", { class: "funnel-label" }, [
          el("b", { text: s.stage }),
          i === 0 ? el("span", { class: "muted small", text: "All tasks" }) : el("span", { class: "small" }, [el("b", { text: (prev ? Math.round((s.count / prev) * 100) : 0) + "%" }), el("span", { class: "muted", text: " of " + stages[i - 1].stage.toLowerCase() })]),
        ]),
        art,
      ]);
    }));
  }

  // Work by status, as Loopo's revenue-by-channel card: one segmented bar, then a row per status
  var STATUS_FILL = { todo: ["#9b9ba3", "#b9b9c0"], doing: ["#2a78d6", "#6aa3e8"], review: ["#c98500", "#e6b24a"], done: ["#18b170", "#5fcf9f"] };
  function byStatus(counts, ctx) {
    var total = ctx.STATUS.reduce(function (n, s) { return n + (counts[s.id] || 0); }, 0);
    if (!total) return el("p", { class: "muted small", text: "No tasks yet." });
    var pct = function (n) { return Math.round((n / total) * 100); };
    return el("div", { class: "by-status" }, [
      el("div", { class: "seg-bar", role: "img", "aria-label": ctx.STATUS.map(function (s) { return s.label + " " + (counts[s.id] || 0); }).join(", ") }, ctx.STATUS.filter(function (s) { return counts[s.id]; }).map(function (s) {
        return el("span", { class: "seg", title: s.label + ": " + counts[s.id], style: "flex:" + counts[s.id] + ";background:linear-gradient(90deg," + STATUS_FILL[s.id][0] + " 0%," + STATUS_FILL[s.id][0] + " 70%," + STATUS_FILL[s.id][1] + " 100%)" });
      })),
      el("ul", { class: "seg-rows" }, ctx.STATUS.map(function (s) {
        var n = counts[s.id] || 0;
        return el("li", {}, [
          el("span", { class: "seg-key", style: "background:" + STATUS_FILL[s.id][0] }),
          el("span", { class: "seg-name" }, [el("b", { text: s.label }), el("span", { class: "muted small", text: pct(n) + "% of tasks" })]),
          el("span", { class: "seg-value", text: String(n) }),
        ]);
      })),
    ]);
  }

  // Finished on time, as Loopo's outcome: a line of numbers over a split bar (hatched remainder)
  function outcome(d) {
    var total = d.onTime + d.late;
    if (!total) return el("p", { class: "muted small", text: d.noDue ? "Finished tasks didn't have due dates." : "Nothing finished yet." });
    var share = d.onTime / total;
    return el("div", { class: "outcome" }, [
      el("p", { class: "outcome-line" }, [
        el("span", { class: "muted", text: "On time " }), el("b", { text: String(d.onTime) }), el("span", { class: "muted", text: "  ·  " + Math.round(share * 100) + "%" }),
        el("span", { class: "spacer" }),
        el("span", { class: "muted", text: "Late " }), el("b", { text: String(d.late) }),
      ]),
      el("div", { class: "outcome-bar", role: "img", "aria-label": d.onTime + " on time, " + d.late + " late" }, [
        d.onTime ? el("span", { class: "ob-on", style: "flex:" + d.onTime }) : null,
        d.late ? el("span", { class: "ob-off", style: "flex:" + d.late }) : null,
      ]),
      d.noDue ? el("p", { class: "muted small", text: d.noDue + " more finished without a due date" }) : null,
    ]);
  }

  // Capsule bars in pale tracks; the latest week saturated, the rest tinted
  function capsules(weeks) {
    var max = Math.max(1, Math.max.apply(null, weeks.map(function (w) { return w.count; })));
    var focus = weeks.length - 1;
    var tip = el("div", { class: "capsule-tip" });
    var label = function (w) { return "Week of " + new Date(w.week + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
    var show = function (i) {
      focus = i;
      tip.replaceChildren(el("span", { class: "muted small", text: label(weeks[i]) }), el("b", { text: plural(weeks[i].count, "task") + " done" }));
      cols.forEach(function (c, k) { c.classList.toggle("on", k === i); });
    };
    var cols = weeks.map(function (w, i) {
      var c = el("button", { type: "button", class: "capsule", "aria-label": label(w) + ": " + w.count + " done" }, [
        el("span", { class: "capsule-track" }, [el("span", { class: "capsule-fill", style: "height:" + (w.count ? Math.max(8, (w.count / max) * 100) : 0) + "%" })]),
        el("span", { class: "capsule-x", text: i % 3 === 2 || i === weeks.length - 1 ? new Date(w.week + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "" }),
      ]);
      c.addEventListener("mouseenter", function () { show(i); });
      c.addEventListener("focus", function () { show(i); });
      return c;
    });
    var wrap = el("div", { class: "capsules-wrap" }, [tip, el("div", { class: "capsules" }, cols)]);
    show(focus);
    return wrap;
  }

  function workload(people, ctx) {
    if (!people.length) return el("p", { class: "muted small", text: "No one on this project yet." });
    var max = Math.max(1, Math.max.apply(null, people.map(function (p) { return p.open; })));
    return el("div", {}, [
      el("div", { class: "legend" }, [el("span", {}, [el("i", { class: "key s1" }), "On track"]), el("span", {}, [el("i", { class: "key danger" }), "Overdue"])]),
      el("ul", { class: "workload" }, people.map(function (p) {
        var onTrack = p.open - p.overdue;
        return el("li", { title: p.name + ": " + p.open + " open, " + p.overdue + " overdue, " + p.done + " done" }, [
          p.email ? ctx.avatar(p.email, "xs") : el("span", { class: "avatar xs unassigned", html: K.icon("users") }),
          el("span", { class: "wl-name", text: p.name }),
          el("span", { class: "wl-bar" }, [
            onTrack ? el("i", { class: "s1", style: "width:" + (onTrack / max) * 100 + "%" }) : null,
            p.overdue ? el("i", { class: "danger", style: "width:" + (p.overdue / max) * 100 + "%" }) : null,
          ]),
          el("span", { class: "wl-num", text: String(p.open) }),
        ]);
      })),
    ]);
  }

  function upcoming(items, ctx) {
    if (!items.length) return el("p", { class: "muted small", text: "Nothing due in the next three weeks." });
    return el("ul", { class: "up-next" }, items.map(function (u) {
      var when = u.days < 0 ? -u.days + "d late" : u.days === 0 ? "Today" : u.days === 1 ? "Tomorrow" : "In " + u.days + "d";
      var row = el(u.kind === "task" ? "button" : "div", { class: "up-row" + (u.days < 0 ? " late" : ""), type: u.kind === "task" ? "button" : null }, [
        el("span", { class: "up-icon " + u.kind, html: K.icon(u.kind === "task" ? "check" : "flag") }),
        el("span", { class: "up-text" }, [el("b", { text: u.title }), el("span", { class: "muted small", text: (u.kind === "milestone" ? "Milestone · " : "") + ctx.short(u.date) })]),
        el("span", { class: "up-when", text: when }),
      ]);
      if (u.kind === "task") row.addEventListener("click", function () { ctx.openTask(u.id); });
      return row;
    }));
  }

  // 7 × 12 grid, Monday first; one sequential hue
  function heatmap(h) {
    var max = Math.max(1, Math.max.apply(null, h.days));
    var level = function (n) { return n ? Math.min(4, Math.ceil((n / max) * 4)) : 0; };
    var start = new Date(h.start + "T00:00:00");
    var cells = [];
    for (var row = 0; row < 7; row++) {
      for (var col = 0; col < 12; col++) {
        var i = col * 7 + row;
        var d = new Date(start); d.setDate(d.getDate() + i);
        var future = d > new Date();
        cells.push(el("span", { class: "hm-cell l" + (future ? "x" : level(h.days[i])), title: future ? "" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) + ": " + plural(h.days[i], "update") }));
      }
    }
    return el("div", { class: "heatmap" }, [
      el("div", { class: "hm-days" }, ["Mon", "", "Wed", "", "Fri", "", "Sun"].map(function (d) { return el("span", { text: d }); })),
      el("div", { class: "hm-grid" }, cells),
      el("div", { class: "hm-legend" }, [el("span", { class: "muted small", text: "Less" })].concat([0, 1, 2, 3, 4].map(function (l) { return el("span", { class: "hm-cell l" + l }); })).concat([el("span", { class: "muted small", text: "More" })])),
    ]);
  }

  function milestones(list, ctx) {
    if (!list.length) return el("p", { class: "muted small" }, ["No milestones yet. ", el("a", { href: "/milestones?project=" + encodeURIComponent(ctx.projectId()), text: "Plan them" })]);
    return el("ul", { class: "ms-progress" }, list.map(function (m) {
      var pct = m.tasks ? m.done / m.tasks : m.status === "done" ? 1 : 0;
      var due = m.dueDate ? ctx.relDue(m.dueDate, m.status) : null;
      return el("li", { class: m.status === "done" ? "done" : "" }, [
        el("div", { class: "ms-top" }, [el("b", { text: m.title }), el("span", { class: "muted small" + (due && due.cls === "overdue" ? " late" : ""), text: m.status === "done" ? "Done" : due ? due.text : "No date" })]),
        el("div", { class: "ms-bar" }, [el("i", { style: "width:" + Math.round(pct * 100) + "%" })]),
        el("span", { class: "muted small", text: m.tasks ? m.done + " of " + plural(m.tasks, "task") + " done" : "No tasks linked" }),
      ]);
    }));
  }

  var KIND = { created: "added", status: "moved", completed: "completed", assigned: "assigned", due: "rescheduled", renamed: "renamed", priority: "reprioritised", commented: "commented on", deleted: "deleted" };
  function recent(items, ctx) {
    if (!items.length) return el("p", { class: "muted small", text: "Nothing yet." });
    return el("ol", { class: "pm-feed" }, items.slice(0, 10).map(function (a) {
      // GitHub: "created the repository owner/name", "committed “Fix login” (3 files)"
      if (a.kind === "repo" || a.kind === "commit") {
        var d = a.detail || {};
        var label = a.kind === "repo" ? (d.action || "linked") + " the repository " + (d.repo || "") : "committed “" + String(d.message || "changes").split("\n")[0].slice(0, 70) + "”" + (d.files > 1 ? " (" + d.files + " files)" : d.path ? " to " + d.path : "");
        return el("li", {}, [el("span", { class: "feed-dot k-brand", title: "GitHub", html: K.brand("github", 14) }), el("p", {}, [el("b", { text: a.actor }), " ", d.url ? el("a", { href: d.url, target: "_blank", rel: "noopener noreferrer", class: "feed-task", text: label }) : label]), el("span", { class: "muted small", text: ctx.ago(a.at) })]);
      }
      var title = a.title || (a.detail && a.detail.title) || "a task";
      var name = el(a.taskId && a.title ? "button" : "span", { class: "feed-task", type: a.taskId && a.title ? "button" : null, text: title });
      if (a.taskId && a.title) name.addEventListener("click", function () { ctx.openTask(a.taskId); });
      return el("li", {}, [el("span", { class: "feed-dot k-" + a.kind }), el("p", {}, [el("b", { text: a.actor }), " " + (KIND[a.kind] || a.kind) + " ", name]), el("span", { class: "muted small", text: ctx.ago(a.at) })]);
    }));
  }

  // ======================= Board =======================
  function taskCard(t, ctx) {
    var due = ctx.relDue(t.dueDate, t.status);
    var done = t.checklist.filter(function (c) { return c.done; }).length;
    var card = el("button", { type: "button", class: "task-card" + (t.status === "done" ? " is-done" : ""), draggable: "true", "data-task": t.id }, [
      t.labels.length ? el("span", { class: "task-labels" }, t.labels.slice(0, 3).map(ctx.labelChip)) : null,
      el("span", { class: "task-title", text: t.title }),
      el("span", { class: "task-meta" }, [
        ctx.priorityIcon(t.priority),
        due ? el("span", { class: "due-chip " + due.cls, html: K.icon("cal") }, [due.text]) : null,
        t.checklist.length ? el("span", { class: "meta-chip" + (done === t.checklist.length ? " complete" : ""), html: K.icon("check") }, [done + "/" + t.checklist.length]) : null,
        t.comments ? el("span", { class: "meta-chip", html: K.icon("chat") }, [String(t.comments)]) : null,
        el("span", { class: "spacer" }),
        t.assigneeEmail ? ctx.avatar(t.assigneeEmail, "xs") : null,
      ]),
    ]);
    card.addEventListener("click", function () { ctx.openTask(t.id); });
    return card;
  }

  function board(tasks, ctx) {
    var dragging = null;
    var root = el("div", { class: "board" });
    ctx.STATUS.forEach(function (s) {
      var PRI = ["urgent", "high", "medium", "low", "none"];
      var order = {
        manual: function (a, b) { return a.position - b.position; },
        due: function (a, b) { return (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.position - b.position; },
        priority: function (a, b) { return PRI.indexOf(a.priority) - PRI.indexOf(b.priority) || a.position - b.position; },
        updated: function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); },
      }[ctx.state.boardSort] || function (a, b) { return a.position - b.position; };
      var list = tasks.filter(function (t) { return t.status === s.id; }).sort(order);
      var cards = el("div", { class: "board-cards", "data-status": s.id }, list.map(function (t) { return taskCard(t, ctx); }));
      var add = el("button", { type: "button", class: "board-add", html: K.icon("plus") + "Add task" });
      add.addEventListener("click", function () {
        var input = el("textarea", { class: "board-input", rows: "2", placeholder: "Task title, then Enter", "aria-label": "New task title" });
        add.replaceWith(input);
        input.focus();
        var done = async function (keep) {
          var v = input.value.trim();
          if (v) { input.value = ""; await ctx.createTask({ title: v, status: s.id }); }
          if (!keep) ctx.redraw();
        };
        input.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); done(false).then(function () { var b = document.querySelector('.board-col[data-col="' + s.id + '"] .board-add'); if (b) b.click(); }); }
          if (e.key === "Escape") ctx.redraw();
        });
        input.addEventListener("blur", function () { if (!input.value.trim()) setTimeout(ctx.redraw, 100); });
      });
      var col = el("section", { class: "board-col st-col-" + s.id, "data-col": s.id, "aria-label": s.label }, [
        el("header", { class: "board-head" }, [ctx.statusDot(s.id), el("b", { text: s.label }), el("span", { class: "board-count", text: String(list.length) })]),
        cards, add,
      ]);
      root.append(col);
    });

    // Drag and drop between and within columns; a line shows where the card will land
    var marker = el("div", { class: "drop-marker" });
    function placeFor(container, y) {
      var items = Array.prototype.filter.call(container.querySelectorAll(".task-card"), function (c) { return c.dataset.task !== dragging; });
      for (var i = 0; i < items.length; i++) {
        var box = items[i].getBoundingClientRect();
        if (y < box.top + box.height / 2) return { before: items[i], index: i, items: items };
      }
      return { before: null, index: items.length, items: items };
    }
    root.addEventListener("dragstart", function (e) {
      var card = e.target.closest && e.target.closest(".task-card");
      if (!card) return;
      dragging = card.dataset.task;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragging);
      requestAnimationFrame(function () { card.classList.add("dragging"); });
    });
    root.addEventListener("dragend", function () {
      dragging = null;
      marker.remove();
      root.querySelectorAll(".dragging, .drag-over").forEach(function (n) { n.classList.remove("dragging", "drag-over"); });
    });
    root.addEventListener("dragover", function (e) {
      if (!dragging) return;
      var cards = e.target.closest && (e.target.closest(".board-col") || {}).querySelector && e.target.closest(".board-col").querySelector(".board-cards");
      if (!cards) return;
      e.preventDefault();
      root.querySelectorAll(".drag-over").forEach(function (n) { if (n !== cards.parentNode) n.classList.remove("drag-over"); });
      cards.parentNode.classList.add("drag-over");
      var spot = placeFor(cards, e.clientY);
      if (spot.before) cards.insertBefore(marker, spot.before); else cards.appendChild(marker);
    });
    root.addEventListener("drop", function (e) {
      if (!dragging) return;
      var colEl = e.target.closest && e.target.closest(".board-col");
      if (!colEl) return;
      e.preventDefault();
      var cards = colEl.querySelector(".board-cards");
      var spot = placeFor(cards, e.clientY);
      var ids = spot.items.map(function (c) { return c.dataset.task; });
      var prev = spot.index > 0 ? ctx.findTask(ids[spot.index - 1]) : null;
      var next = spot.index < ids.length ? ctx.findTask(ids[spot.index]) : null;
      var position = prev && next ? (prev.position + next.position) / 2 : prev ? prev.position + 1024 : next ? next.position - 1024 : 1024;
      var taskId = dragging;
      var status = colEl.dataset.col;
      var t = ctx.findTask(taskId);
      dragging = null;
      marker.remove();
      // Sorted by due date or priority, a drop only changes the column
      if (ctx.state.boardSort !== "manual") { if (t && t.status !== status) ctx.updateTask(taskId, { status: status }); return; }
      if (t && (t.status !== status || t.position !== position)) ctx.updateTask(taskId, { status: status, position: position });
    });
    return root;
  }

  // ======================= List =======================
  function list(tasks, ctx) {
    var st = ctx.state;
    st.listSort = st.listSort || { key: "due", dir: 1 };
    st.selected = st.selected || {};
    st.collapsed = st.collapsed || { done: false };
    var sorters = {
      title: function (t) { return t.title.toLowerCase(); },
      assignee: function (t) { var p = ctx.person(t.assigneeEmail); return p ? p.name.toLowerCase() : "~"; },
      due: function (t) { return t.dueDate || "9999"; },
      priority: function (t) { return ["urgent", "high", "medium", "low", "none"].indexOf(t.priority); },
      milestone: function (t) { var m = st.data.milestones.filter(function (x) { return x.id === t.milestoneId; })[0]; return m ? m.title.toLowerCase() : "~"; },
    };
    var sort = function (arr) {
      var f = sorters[st.listSort.key];
      return arr.slice().sort(function (a, b) { var x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : a.position - b.position) * st.listSort.dir; });
    };
    var head = function (label, key) {
      if (!key) return el("th", { text: label });
      var on = st.listSort.key === key;
      var b = el("button", { type: "button", class: "th-sort" + (on ? " on" : ""), "aria-label": "Sort by " + label }, [label, on ? el("span", { text: st.listSort.dir > 0 ? " ↑" : " ↓" }) : null]);
      b.addEventListener("click", function () { st.listSort = { key: key, dir: on ? -st.listSort.dir : 1 }; ctx.redraw(); });
      return el("th", { "aria-sort": on ? (st.listSort.dir > 0 ? "ascending" : "descending") : null }, [b]);
    };
    var selectedIds = function () { return Object.keys(st.selected).filter(function (k) { return st.selected[k] && ctx.findTask(k); }); };

    var groups = ctx.STATUS.map(function (s) {
      var rows = sort(tasks.filter(function (t) { return t.status === s.id; }));
      var collapsed = st.collapsed[s.id];
      var toggle = el("button", { type: "button", class: "group-toggle" + (collapsed ? " collapsed" : ""), "aria-expanded": String(!collapsed) }, [el("span", { class: "chev", html: K.icon("chev") }), ctx.statusDot(s.id), el("b", { text: s.label }), el("span", { class: "board-count", text: String(rows.length) })]);
      toggle.addEventListener("click", function () { st.collapsed[s.id] = !collapsed; ctx.redraw(); });
      var body = collapsed ? [] : rows.map(function (t) {
        var box = el("input", { type: "checkbox", "aria-label": "Select " + t.title });
        box.checked = !!st.selected[t.id];
        box.addEventListener("change", function () { st.selected[t.id] = box.checked; ctx.redraw(); });
        var complete = el("button", { type: "button", class: "row-check" + (t.status === "done" ? " on" : ""), "aria-label": t.status === "done" ? "Mark as not done" : "Mark as done", html: K.icon("check") });
        complete.addEventListener("click", function () { ctx.updateTask(t.id, { status: t.status === "done" ? "todo" : "done" }); });
        var title = el("button", { type: "button", class: "row-title", text: t.title });
        title.addEventListener("click", function () { ctx.openTask(t.id); });
        var due = ctx.relDue(t.dueDate, t.status);
        var ms = st.data.milestones.filter(function (m) { return m.id === t.milestoneId; })[0];
        return el("tr", { class: (st.selected[t.id] ? "selected " : "") + (t.status === "done" ? "is-done" : "") }, [
          el("td", { class: "td-check" }, [box]),
          el("td", { class: "td-title" }, [complete, title, t.labels.length ? el("span", { class: "task-labels" }, t.labels.slice(0, 2).map(ctx.labelChip)) : null]),
          el("td", {}, [t.assigneeEmail ? el("span", { class: "who-inline" }, [ctx.avatar(t.assigneeEmail, "xs"), el("span", { text: (ctx.person(t.assigneeEmail) || {}).name || t.assigneeEmail })]) : el("span", { class: "muted", text: "–" })]),
          el("td", {}, [ctx.dueButton(t, "due-cell")]),
          el("td", {}, [ctx.priorityIcon(t.priority) || el("span", { class: "muted", text: "–" }), t.priority !== "none" ? el("span", { class: "small", text: " " + ctx.PRIORITY[t.priority] }) : null]),
          el("td", { class: "muted", text: ms ? ms.title : "–" }),
        ]);
      });
      if (!collapsed) {
        var add = el("input", { class: "list-add", placeholder: "+ Add a task to " + s.label.toLowerCase(), "aria-label": "Add a task to " + s.label });
        add.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && add.value.trim()) { e.preventDefault(); var v = add.value; add.value = ""; ctx.createTask({ title: v, status: s.id }).then(function () { var n = document.querySelector('.list-add[aria-label="Add a task to ' + s.label + '"]'); if (n) n.focus(); }); }
        });
        body.push(el("tr", { class: "add-row" }, [el("td"), el("td", { colspan: "5" }, [add])]));
      }
      return [el("tr", { class: "group-row" }, [el("td", { colspan: "6" }, [toggle])])].concat(body);
    });
    var sel = selectedIds();
    var bulk = null;
    if (sel.length) {
      var action = function (label, fn, cls) { var b = el("button", { type: "button", class: "btn btn-ghost btn-sm " + (cls || ""), text: label }); b.addEventListener("click", fn); return b; };
      var assign = el("select", { class: "pw-filter", "aria-label": "Assign selected tasks" }, [el("option", { value: "", text: "Assign to…" })].concat(st.data.people.map(function (p) { return el("option", { value: p.email, text: p.name }); })).concat([el("option", { value: "__none", text: "Unassigned" })]));
      assign.addEventListener("change", function () { var v = assign.value === "__none" ? null : assign.value; sel.forEach(function (i) { ctx.updateTask(i, { assigneeEmail: v }); }); });
      var move = el("select", { class: "pw-filter", "aria-label": "Move selected tasks" }, [el("option", { value: "", text: "Move to…" })].concat(ctx.STATUS.map(function (s) { return el("option", { value: s.id, text: s.label }); })));
      move.addEventListener("change", function () { sel.forEach(function (i) { ctx.updateTask(i, { status: move.value }); }); });
      var del = action("Delete", function () {
        if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "Delete " + sel.length + "?"; return; }
        sel.forEach(function (i) { st.selected[i] = false; ctx.deleteTask(i); });
      }, "danger-text");
      bulk = el("div", { class: "bulk-bar", role: "region", "aria-label": "Selected tasks" }, [
        el("b", { text: plural(sel.length, "task") + " selected" }),
        action("Mark done", function () { sel.forEach(function (i) { ctx.updateTask(i, { status: "done" }); }); }),
        move, assign, del,
        el("span", { class: "spacer" }),
        action("Clear", function () { st.selected = {}; ctx.redraw(); }),
      ]);
    }
    var allBox = el("input", { type: "checkbox", "aria-label": "Select all" });
    allBox.checked = tasks.length > 0 && tasks.every(function (t) { return st.selected[t.id]; });
    allBox.addEventListener("change", function () { tasks.forEach(function (t) { st.selected[t.id] = allBox.checked; }); ctx.redraw(); });
    return el("div", { class: "task-list" }, [
      bulk,
      el("div", { class: "admin-table" }, [el("table", { class: "list-table" }, [
        el("thead", {}, [el("tr", {}, [el("th", { class: "td-check" }, [allBox]), head("Task", "title"), head("Assignee", "assignee"), head("Due", "due"), head("Priority", "priority"), head("Milestone", "milestone")])]),
        el("tbody", {}, [].concat.apply([], groups)),
      ])]),
    ]);
  }

  // ======================= Timeline (Gantt) =======================
  function timeline(tasks, ctx) {
    var st = ctx.state;
    st.zoom = st.zoom || "week";
    var DAY_W = { week: 34, month: 12, quarter: 5 }[st.zoom];
    var today = ctx.today();
    var dated = tasks.filter(function (t) { return t.startDate || t.dueDate; });
    var allDates = [today].concat(dated.map(function (t) { return t.startDate || t.dueDate; }), dated.map(function (t) { return t.dueDate || t.startDate; }), st.data.milestones.map(function (m) { return m.dueDate; }).filter(Boolean), st.data.milestones.map(function (m) { return m.startDate; }).filter(Boolean));
    allDates.sort();
    var from = ctx.addDays(allDates[0], -7);
    var to = ctx.addDays(allDates[allDates.length - 1], 21);
    // Start on a Monday
    var fd = ctx.parseDay(from); fd.setDate(fd.getDate() - ((fd.getDay() + 6) % 7)); from = ctx.iso(fd);
    var days = ctx.daysBetween(from, to) + 1;
    var width = days * DAY_W;
    var x = function (date) { return ctx.daysBetween(from, date) * DAY_W; };

    // Rows: grouped by milestone (in date order), then tasks with no milestone
    var groups = st.data.milestones.map(function (m) { return { m: m, tasks: tasks.filter(function (t) { return t.milestoneId === m.id; }) }; })
      .filter(function (g) { return g.tasks.length || g.m.dueDate; });
    var loose = tasks.filter(function (t) { return !t.milestoneId || !st.data.milestones.some(function (m) { return m.id === t.milestoneId; }); });
    if (loose.length) groups.push({ m: null, tasks: loose });
    var sortTasks = function (arr) { return arr.slice().sort(function (a, b) { return (a.startDate || a.dueDate || "9999").localeCompare(b.startDate || b.dueDate || "9999"); }); };

    var names = el("div", { class: "tl-names" }, [el("div", { class: "tl-corner" }, [zoomControl()])]);
    var lanes = el("div", { class: "tl-lanes", style: "width:" + width + "px" });

    // Header: months and days
    var head = el("div", { class: "tl-head", style: "width:" + width + "px" });
    var monthRow = el("div", { class: "tl-months" });
    var dayRow = el("div", { class: "tl-days" });
    for (var i = 0; i < days; i++) {
      var d = ctx.addDays(from, i);
      var dd = ctx.parseDay(d);
      if (dd.getDate() === 1 || i === 0) monthRow.append(el("span", { style: "left:" + i * DAY_W + "px", text: dd.toLocaleDateString(undefined, { month: "long", year: "numeric" }) }));
      var show = st.zoom === "week" || (st.zoom === "month" && dd.getDay() === 1) || (st.zoom === "quarter" && dd.getDate() === 1);
      if (show) dayRow.append(el("span", { class: d === today ? "today" : (dd.getDay() === 0 || dd.getDay() === 6) && st.zoom === "week" ? "weekend" : "", style: "left:" + i * DAY_W + "px;width:" + (st.zoom === "week" ? DAY_W : 7 * DAY_W) + "px", text: st.zoom === "week" ? dd.toLocaleDateString(undefined, { weekday: "narrow" }) + " " + dd.getDate() : dd.toLocaleDateString(undefined, { day: "numeric", month: "short" }) }));
    }
    head.append(monthRow, dayRow);

    // Weekend shading and the today line sit behind the bars
    var bg = el("div", { class: "tl-bg", style: "width:" + width + "px" });
    if (st.zoom !== "quarter") for (var k = 0; k < days; k++) { var wd = ctx.parseDay(ctx.addDays(from, k)).getDay(); if (wd === 0 || wd === 6) bg.append(el("span", { class: "tl-weekend", style: "left:" + k * DAY_W + "px;width:" + DAY_W + "px" })); }
    bg.append(el("span", { class: "tl-today", style: "left:" + (x(today) + DAY_W / 2) + "px" }, [el("b", { text: "Today" })]));

    groups.forEach(function (g) {
      var m = g.m;
      var mStart = m ? m.startDate || sortTasks(g.tasks).map(function (t) { return t.startDate || t.dueDate; }).filter(Boolean)[0] || m.dueDate : null;
      names.append(el("div", { class: "tl-name tl-group" }, [el("span", { html: K.icon(m ? "flag" : "folder") }), el("b", { text: m ? m.title : "No milestone" }), el("span", { class: "board-count", text: String(g.tasks.length) })]));
      var lane = el("div", { class: "tl-lane tl-group-lane" });
      if (m && m.dueDate) {
        if (mStart && mStart < m.dueDate) lane.append(el("span", { class: "tl-phase" + (m.status === "done" ? " done" : ""), style: "left:" + x(mStart) + "px;width:" + (x(m.dueDate) - x(mStart) + DAY_W) + "px", title: m.title + ": " + ctx.short(mStart) + " – " + ctx.short(m.dueDate) }));
        lane.append(el("span", { class: "tl-diamond" + (m.status === "done" ? " done" : ""), style: "left:" + (x(m.dueDate) + DAY_W / 2) + "px", title: m.title + " due " + ctx.short(m.dueDate) }));
      }
      lanes.append(lane);
      sortTasks(g.tasks).forEach(function (t) {
        var name = el("button", { type: "button", class: "tl-name" + (t.status === "done" ? " is-done" : "") }, [ctx.statusDot(t.status), el("span", { class: "tl-label", text: t.title }), t.assigneeEmail ? ctx.avatar(t.assigneeEmail, "xs") : null]);
        name.addEventListener("click", function () { ctx.openTask(t.id); });
        names.append(name);
        var row = el("div", { class: "tl-lane" });
        if (t.startDate || t.dueDate) row.append(bar(t));
        else {
          // No dates yet: click the row to schedule it from that day
          row.classList.add("tl-empty");
          row.title = "Click to schedule “" + t.title + "”";
          row.addEventListener("click", function (e) {
            var box = row.getBoundingClientRect();
            var day = ctx.addDays(from, Math.floor((e.clientX - box.left) / DAY_W));
            ctx.updateTask(t.id, { startDate: day, dueDate: ctx.addDays(day, 2) });
          });
        }
        lanes.append(row);
      });
    });

    function bar(t) {
      var s = t.startDate || t.dueDate;
      var e = t.dueDate || t.startDate;
      var due = ctx.relDue(t.dueDate, t.status);
      var b = el("div", { class: "tl-bar st-" + t.status + (due && due.cls === "overdue" ? " late" : ""), style: "left:" + x(s) + "px;width:" + (x(e) - x(s) + DAY_W) + "px", tabindex: "0", role: "button", "aria-label": t.title + ", " + ctx.short(s) + " to " + ctx.short(e) + ". Drag to move, drag the edges to change dates." }, [
        el("span", { class: "tl-grip l" }), el("span", { class: "tl-bar-text", text: t.title }), el("span", { class: "tl-grip r" }),
      ]);
      b.title = t.title + "\n" + ctx.short(s) + " – " + ctx.short(e) + (t.assigneeEmail ? "\n" + ((ctx.person(t.assigneeEmail) || {}).name || "") : "");
      // Drag: whole bar moves both dates; edges change one
      b.addEventListener("pointerdown", function (ev) {
        if (ev.button !== 0) return;
        var mode = ev.target.classList.contains("l") ? "start" : ev.target.classList.contains("r") ? "end" : "move";
        var startX = ev.clientX;
        var moved = 0;
        var left0 = x(s), width0 = x(e) - x(s) + DAY_W;
        b.setPointerCapture(ev.pointerId);
        b.classList.add("dragging");
        var onMove = function (mv) {
          moved = Math.round((mv.clientX - startX) / DAY_W);
          if (mode === "move") b.style.left = left0 + moved * DAY_W + "px";
          else if (mode === "start") { var m2 = Math.min(moved, Math.round(width0 / DAY_W) - 1); b.style.left = left0 + m2 * DAY_W + "px"; b.style.width = width0 - m2 * DAY_W + "px"; }
          else { var m3 = Math.max(moved, 1 - Math.round(width0 / DAY_W)); b.style.width = width0 + m3 * DAY_W + "px"; }
        };
        var onUp = function () {
          b.removeEventListener("pointermove", onMove);
          b.removeEventListener("pointerup", onUp);
          b.classList.remove("dragging");
          if (!moved) { ctx.openTask(t.id); return; }
          var patch = {};
          if (mode === "move") { patch.startDate = ctx.addDays(s, moved); patch.dueDate = ctx.addDays(e, moved); }
          else if (mode === "start") patch.startDate = ctx.addDays(s, Math.min(moved, ctx.daysBetween(s, e)));
          else patch.dueDate = ctx.addDays(e, Math.max(moved, -ctx.daysBetween(s, e)));
          if (!t.startDate && patch.startDate === undefined && mode === "end") patch.startDate = s;
          if (!t.dueDate && patch.dueDate === undefined) patch.dueDate = e;
          ctx.updateTask(t.id, patch);
        };
        b.addEventListener("pointermove", onMove);
        b.addEventListener("pointerup", onUp);
      });
      // Keyboard: arrows move a day, shift+arrows change the due date, Enter opens
      b.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") { ctx.openTask(t.id); return; }
        var dir = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (!dir) return;
        ev.preventDefault();
        if (ev.shiftKey) ctx.updateTask(t.id, { startDate: s, dueDate: ctx.addDays(e, ctx.daysBetween(s, ctx.addDays(e, dir)) < 0 ? 0 : dir) });
        else ctx.updateTask(t.id, { startDate: ctx.addDays(s, dir), dueDate: ctx.addDays(e, dir) });
      });
      return b;
    }

    function zoomControl() {
      return el("div", { class: "range tl-zoom", role: "group", "aria-label": "Zoom" }, [["week", "Days"], ["month", "Weeks"], ["quarter", "Months"]].map(function (z) {
        var b = el("button", { type: "button", class: st.zoom === z[0] ? "on" : "", "aria-pressed": String(st.zoom === z[0]), text: z[1] });
        b.addEventListener("click", function () { st.zoom = z[0]; st.tlScrolled = false; ctx.redraw(); });
        return b;
      }));
    }

    if (!tasks.length && !st.data.milestones.length) return el("div", { class: "pm-empty-banner" }, [el("div", {}, [el("b", { text: "Nothing on the timeline yet" }), el("span", { class: "muted", text: "Add tasks with start and due dates, or milestones, and they'll appear here." })])]);
    var scroll = el("div", { class: "tl-scroll" }, [head, el("div", { class: "tl-body", style: "width:" + width + "px" }, [bg, lanes])]);
    var wrap = el("div", { class: "timeline" }, [names, scroll]);
    // Open near today the first time
    requestAnimationFrame(function () { if (!st.tlScrolled) { scroll.scrollLeft = Math.max(0, x(today) - 160); st.tlScrolled = true; } });
    return wrap;
  }

  // ======================= Calendar =======================
  function calendar(tasks, ctx) {
    var st = ctx.state;
    var now = ctx.parseDay(ctx.today());
    st.calMonth = st.calMonth || ctx.iso(new Date(now.getFullYear(), now.getMonth(), 1));
    var first = ctx.parseDay(st.calMonth);
    var start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    var weeks = Math.ceil((((first.getDay() + 6) % 7) + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) / 7);
    var shift = function (n) { st.calMonth = ctx.iso(new Date(first.getFullYear(), first.getMonth() + n, 1)); ctx.redraw(); };
    var nav = el("div", { class: "cal-nav" }, [
      el("h2", { text: first.toLocaleDateString(undefined, { month: "long", year: "numeric" }) }),
      el("span", { class: "spacer" }),
      el("button", { type: "button", class: "icon-btn", "aria-label": "Previous month", html: K.icon("left"), onclick: function () { shift(-1); } }),
      el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Today", onclick: function () { st.calMonth = null; ctx.redraw(); } }),
      el("button", { type: "button", class: "icon-btn flip", "aria-label": "Next month", html: K.icon("left"), onclick: function () { shift(1); } }),
    ]);
    var byDay = {};
    tasks.forEach(function (t) { if (t.dueDate) (byDay[t.dueDate] = byDay[t.dueDate] || []).push({ t: t }); });
    st.data.milestones.forEach(function (m) { if (m.dueDate) (byDay[m.dueDate] = byDay[m.dueDate] || []).push({ m: m }); });
    var dragging = null;
    var grid = el("div", { class: "cal-grid", style: "grid-template-rows: auto repeat(" + weeks + ", minmax(110px, 1fr))" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (d) { return el("div", { class: "cal-dow", text: d }); }));
    for (var i = 0; i < weeks * 7; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var day = ctx.iso(d);
      var items = byDay[day] || [];
      var chips = items.slice(0, 4).map(function (it) {
        if (it.m) return el("span", { class: "cal-chip ms" + (it.m.status === "done" ? " done" : ""), title: "Milestone: " + it.m.title }, [el("span", { html: K.icon("flag") }), it.m.title]);
        var t = it.t;
        var due = ctx.relDue(t.dueDate, t.status);
        var c = el("button", { type: "button", draggable: "true", class: "cal-chip st-" + t.status + (due && due.cls === "overdue" ? " late" : ""), "data-task": t.id, title: t.title }, [ctx.statusDot(t.status), el("span", { text: t.title })]);
        c.addEventListener("click", function (e) { e.stopPropagation(); ctx.openTask(t.id); });
        c.addEventListener("dragstart", function (e) { dragging = t.id; e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; });
        return c;
      });
      if (items.length > 4) chips.push(el("span", { class: "muted small cal-more", text: "+" + (items.length - 4) + " more" }));
      var cell = el("div", { class: "cal-cell" + (d.getMonth() !== first.getMonth() ? " other" : "") + (day === ctx.today() ? " today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " weekend" : ""), "data-day": day }, [
        el("span", { class: "cal-date", text: d.getDate() === 1 ? d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : String(d.getDate()) }),
        el("div", { class: "cal-items" }, chips),
        el("button", { type: "button", class: "cal-add", "aria-label": "Add a task due " + d.toLocaleDateString(), html: K.icon("plus") }),
      ]);
      (function (cell, day) {
        cell.querySelector(".cal-add").addEventListener("click", function () { ctx.quickCreate({ dueDate: day }); });
        cell.addEventListener("dragover", function (e) { if (dragging) { e.preventDefault(); cell.classList.add("drag-over"); } });
        cell.addEventListener("dragleave", function () { cell.classList.remove("drag-over"); });
        cell.addEventListener("drop", function (e) {
          e.preventDefault();
          cell.classList.remove("drag-over");
          var t = dragging && ctx.findTask(dragging);
          dragging = null;
          if (!t || t.dueDate === day) return;
          // Keep the task's length: move the start by the same amount
          var patch = { dueDate: day };
          if (t.startDate && t.dueDate) patch.startDate = ctx.addDays(t.startDate, ctx.daysBetween(t.dueDate, day));
          else if (t.startDate && t.startDate > day) patch.startDate = day;
          ctx.updateTask(t.id, patch);
        });
      })(cell, day);
      grid.append(cell);
    }
    var undated = tasks.filter(function (t) { return !t.dueDate && t.status !== "done"; });
    return el("div", { class: "calendar" }, [
      nav, grid,
      undated.length ? el("details", { class: "cal-undated" }, [el("summary", { text: plural(undated.length, "open task") + " without a due date" }), el("div", { class: "cal-undated-list" }, undated.map(function (t) {
        var c = el("button", { type: "button", draggable: "true", class: "cal-chip st-" + t.status }, [ctx.statusDot(t.status), el("span", { text: t.title })]);
        c.addEventListener("click", function () { ctx.openTask(t.id); });
        c.addEventListener("dragstart", function (e) { dragging = t.id; e.dataTransfer.setData("text/plain", t.id); });
        return c;
      })), el("p", { class: "muted small", text: "Drag one onto a day to give it a due date." })]) : null,
    ]);
  }

  window.KowariProjectViews = { overview: overview, board: board, list: list, timeline: timeline, calendar: calendar };
})();
