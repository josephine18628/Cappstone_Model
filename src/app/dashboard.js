// Dashboard: fill the tick bars and the real library numbers.
(function () {
  var K = window.Kowari;

  function drawTicks(row, on) {
    row.replaceChildren();
    for (var i = 0; i < 40; i++) {
      var tick = document.createElement("i");
      if (i < on) tick.className = "on";
      row.appendChild(tick);
    }
  }
  document.querySelectorAll("[data-ticks]").forEach(function (row) {
    drawTicks(row, Number(row.getAttribute("data-ticks")));
  });

  var done = 1;
  function markDone(name) {
    var step = document.querySelector('[data-step="' + name + '"]');
    if (!step || step.classList.contains("done")) return;
    step.classList.add("done");
    step.querySelector(".step-icon").innerHTML = K.icon("check");
    step.querySelector(".step-icon").removeAttribute("style");
    step.querySelector(".btn").outerHTML = '<span class="pill ok">Done</span>';
    done++;
    document.querySelector("[data-progress]").style.width = done * 20 + "%";
    document.querySelector("[data-progress-label]").textContent = done + " of 5";
    if (done >= 5) finishSetup(true);
  }

  // All five steps done: the Get started card goes away for good, and its neighbour takes the row
  function finishSetup(save) {
    var card = document.querySelector("[data-setup]");
    if (!card) return;
    var grid = card.parentNode;
    card.remove();
    Array.prototype.forEach.call(grid.children, function (c) { c.style.gridColumn = "1 / -1"; });
    if (save) try { localStorage.setItem("kowari-setup-done", "1"); } catch (e) {}
  }
  try { if (localStorage.getItem("kowari-setup-done") === "1") finishSetup(false); } catch (e) {}

  // Steps for features switched off on this account don't apply: count them as done
  K.user.then(function (user) {
    var f = (user && user.features) || {};
    var STEP_FEATURE = { idea: "ideas", research: "research", proposal: "documents", team: "team" };
    Object.keys(STEP_FEATURE).forEach(function (step) { if (f[STEP_FEATURE[step]] === false) markDone(step); });
  });

  K.api("/api/team").then(function (team) {
    var people = 1 + team.members.length;
    document.querySelector('[data-kpi="team"]').textContent = String(people);
    drawTicks(document.querySelector('[data-ticks-for="team"]'), Math.min(40, people * 8));
    document.querySelector('[data-kpi-note="team"]').textContent = team.members.length
      ? "You and " + team.members.length + " teammate" + (team.members.length === 1 ? "" : "s")
      : team.invites.length ? team.invites.length + " invite" + (team.invites.length === 1 ? "" : "s") + " pending" : "Just you for now";
    if (team.members.length || team.invites.length) markDone("team");
  }).catch(function () {});

  // Upcoming milestones, or the usual capstone path when nothing is planned yet
  K.api("/api/milestones/upcoming").then(function (res) {
    var box = document.querySelector("[data-upcoming]");
    box.replaceChildren();
    if (res.total) {
      document.querySelector("[data-ms-note]").textContent = res.done + " of " + res.total + " milestones done";
    }
    if (!res.upcoming.length) {
      var path = ["Topic selection", "Project proposal", "Literature review", "Methodology & build", "Final report & defense"];
      box.append(K.el("p", { class: "muted", text: res.total ? "Everything's done. Well done!" : "No deadlines yet. The usual capstone path:" }));
      if (!res.total) {
        box.append(K.el("ol", { class: "plain-steps" }, path.map(function (p) { return K.el("li", { text: p }); })));
        box.append(K.el("a", { class: "btn btn-accent btn-sm", href: "/milestones", html: K.icon("spark") + "Plan your milestones" }));
      }
      return;
    }
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    res.upcoming.forEach(function (m) {
      var when = "No date";
      var tone = "";
      if (m.dueDate) {
        var p = m.dueDate.split("-").map(Number);
        var days = Math.round((new Date(p[0], p[1] - 1, p[2]) - start) / 86400000);
        when = days < 0 ? -days + " day" + (days === -1 ? "" : "s") + " overdue" : days === 0 ? "Due today" : days === 1 ? "Tomorrow" : "in " + days + " days";
        tone = days < 0 ? "late" : days <= 7 ? "soon" : "";
      }
      box.append(K.el("a", { class: "upcoming-row", href: "/milestones?project=" + encodeURIComponent(m.projectId) }, [
        K.el("b", { text: m.title }),
        K.el("span", { class: "ms-due " + tone, text: when }),
        K.el("span", { class: "muted", text: m.projectTitle }),
      ]));
    });
  }).catch(function () {});

  // Unread @mentions in project conversations
  K.api("/api/messages/mentions").then(function (res) {
    if (!res.mentions.length) return;
    var card = document.querySelector("[data-mentions]");
    var box = card.querySelector("[data-mentions-list]");
    res.mentions.slice(0, 6).forEach(function (m) {
      box.append(K.el("a", { class: "upcoming-row", href: "/project?id=" + encodeURIComponent(m.projectId) + "#messages" }, [
        K.el("b", { text: m.from + " in " + m.projectTitle }),
        K.el("span", { class: "ms-due soon", text: new Date(m.at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) }),
        K.el("span", { class: "muted", text: m.text }),
      ]));
    });
    card.hidden = false;
  }).catch(function () {});

  // Open tasks assigned to me, soonest first; shown once there are any
  K.api("/api/tasks/mine").then(function (res) {
    if (!res.tasks.length) return;
    var card = document.querySelector("[data-my-tasks]");
    var box = card.querySelector("[data-my-tasks-list]");
    var STATUS = { todo: "To do", doing: "In progress", review: "In review" };
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var overdue = 0;
    res.tasks.slice(0, 8).forEach(function (t) {
      var when = "No date";
      var tone = "";
      if (t.dueDate) {
        var p = t.dueDate.split("-").map(Number);
        var days = Math.round((new Date(p[0], p[1] - 1, p[2]) - start) / 86400000);
        when = days < 0 ? -days + " day" + (days === -1 ? "" : "s") + " overdue" : days === 0 ? "Due today" : days === 1 ? "Tomorrow" : "in " + days + " days";
        tone = days < 0 ? "late" : days <= 3 ? "soon" : "";
      }
      box.append(K.el("a", { class: "upcoming-row", href: "/project?id=" + encodeURIComponent(t.projectId) + "&task=" + encodeURIComponent(t.id) + "#board" }, [
        K.el("b", { text: t.title }),
        K.el("span", { class: "ms-due " + tone, text: when }),
        K.el("span", { class: "muted", text: STATUS[t.status] + " · " + t.projectTitle }),
      ]));
    });
    res.tasks.forEach(function (t) { if (t.dueDate && t.dueDate < start.toISOString().slice(0, 10)) overdue++; });
    card.querySelector("[data-my-tasks-note]").textContent = res.tasks.length + " open" + (overdue ? " · " + overdue + " overdue" : "");
    card.hidden = false;
  }).catch(function () {});

  K.api("/api/ideas").then(function (res) {
    document.querySelector('[data-kpi="ideas"]').textContent = String(res.saved);
    drawTicks(document.querySelector('[data-ticks-for="ideas"]'), Math.min(40, res.saved * 4));
    var chats = res.chats.filter(function (c) { return c.ideaCount > 0; }).length;
    if (chats) document.querySelector('[data-kpi-note="ideas"]').textContent = "From " + chats + " idea chat" + (chats === 1 ? "" : "s");
    if (chats) markDone("idea");
  }).catch(function () {});

  K.api("/api/documents").then(function (res) {
    var n = res.documents.length;
    document.querySelector('[data-kpi="docs"]').textContent = String(n);
    drawTicks(document.querySelector('[data-ticks-for="docs"]'), Math.min(40, n * 5));
    if (n) markDone("proposal");
  }).catch(function () {});

  K.papers.loadLibrary().then(function (lib) {
    var count = lib.bookmarks.length;
    document.querySelector('[data-kpi="papers"]').textContent = String(count);
    drawTicks(document.querySelector('[data-ticks-for="papers"]'), Math.min(40, count));
    if (lib.collections.length) {
      document.querySelector('[data-kpi-note="papers"]').textContent = "In " + lib.collections.length + " collection" + (lib.collections.length === 1 ? "" : "s");
    }
    if (count > 0) markDone("research");
  }).catch(function () {});

  // Feedback forms from the Kowari team that are waiting for this person
  K.api("/api/forms").then(function (data) {
    if (!data.forms.length) return;
    var f = data.forms[0];
    var el = K.el;
    var card = el("section", { class: "form-invite", "aria-label": "Feedback request" }, [
      el("span", { class: "form-invite-icon", html: K.icon("form") }),
      el("div", { class: "form-invite-text" }, [
        el("b", { text: f.title }),
        el("span", { class: "muted", text: (f.description ? f.description.slice(0, 140) + (f.description.length > 140 ? "…" : "") + " · " : "") + f.questions + " question" + (f.questions === 1 ? "" : "s") + (data.forms.length > 1 ? " · " + (data.forms.length - 1) + " more waiting" : "") }),
      ]),
      el("a", { class: "btn btn-primary btn-sm", href: "/form?id=" + encodeURIComponent(f.id), text: "Answer" }),
    ]);
    var later = el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Not now" });
    later.addEventListener("click", function () {
      card.remove();
      K.api("/api/forms/" + encodeURIComponent(f.id) + "/dismiss", { method: "POST" }).catch(function () {});
    });
    card.append(later);
    var head = document.querySelector(".page-head");
    head.parentNode.insertBefore(card, head.nextSibling);
  }).catch(function () {});
})();
