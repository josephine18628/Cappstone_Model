// Milestones: per-project timeline with deadlines, status and who's responsible.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var icon = K.icon;
  var picker = document.querySelector(".project-pick");
  var select = picker.querySelector("select");
  var summary = document.querySelector(".ms-summary");
  var body = document.querySelector(".ms-body");

  var STATUS = { todo: "To do", doing: "In progress", done: "Done" };
  var state = { projectId: new URLSearchParams(location.search).get("project") || "", data: null };

  function today() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function parseDay(s) {
    var p = s.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function formatDay(s) {
    return parseDay(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }
  // "in 5 days", "today", "3 days overdue"
  function relative(s, done) {
    var days = Math.round((parseDay(s) - today()) / 86400000);
    if (done) return { text: formatDay(s), tone: "" };
    if (days === 0) return { text: "Due today", tone: "soon" };
    if (days === 1) return { text: "Due tomorrow", tone: "soon" };
    if (days < 0) return { text: -days + " day" + (days === -1 ? "" : "s") + " overdue", tone: "late" };
    return { text: "in " + days + " days", tone: days <= 7 ? "soon" : "" };
  }
  function personName(email) {
    var p = (state.data.people || []).find(function (x) { return x.email === email; });
    return p ? p.name : email;
  }
  function personAvatar(email) {
    var p = (state.data.people || []).find(function (x) { return x.email === email; });
    return p && p.avatar ? K.avatarEl(p.avatar, p.name, "xs") : el("span", { class: "avatar xs", text: initials(personName(email)) });
  }
  function initials(text) {
    var parts = String(text).trim().split(/\s+/);
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }

  function peopleSelect(value, label) {
    var s = el("select", { "aria-label": label || "Responsible" }, [el("option", { value: "", text: "No one assigned" })]);
    state.data.people.forEach(function (p) { s.append(el("option", { value: p.email, text: p.name, selected: p.email === value })); });
    return s;
  }

  async function save(id, fields, message) {
    try {
      await K.api("/api/milestones/" + id, { method: "PATCH", body: fields });
      if (message) K.toast(message);
      await load();
    } catch (err) {
      K.toast(err.message);
    }
  }

  function renderSummary(list) {
    summary.replaceChildren();
    if (!list.length) return;
    var done = list.filter(function (m) { return m.status === "done"; }).length;
    var late = list.filter(function (m) { return m.status !== "done" && m.dueDate && parseDay(m.dueDate) < today(); }).length;
    var next = list.find(function (m) { return m.status !== "done" && m.dueDate; });
    var pct = Math.round((done / list.length) * 100);
    summary.append(el("div", { class: "ms-stats" }, [
      el("div", { class: "kpi" }, [el("div", { class: "kpi-head", html: icon("check") + "Progress" }), el("div", { class: "kpi-body" }, [
        el("div", { class: "kpi-value", text: done + " of " + list.length }),
        el("div", { class: "progress", role: "progressbar", "aria-valuenow": String(pct), "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": "Milestones done" }, [el("span", { style: "width:" + pct + "%" })]),
        el("div", { class: "kpi-note", text: pct + "% complete" }),
      ])]),
      el("div", { class: "kpi" }, [el("div", { class: "kpi-head", html: icon("flag") + "Next deadline" }), el("div", { class: "kpi-body" }, next ? [
        el("div", { class: "kpi-value small-value", text: next.title }),
        el("div", { class: "kpi-note", text: formatDay(next.dueDate) + " · " + relative(next.dueDate).text }),
      ] : [el("div", { class: "kpi-value small-value", text: "Nothing scheduled" }), el("div", { class: "kpi-note", text: "Add due dates to see what's next" })])]),
      el("div", { class: "kpi" + (late ? " kpi-alert" : "") }, [el("div", { class: "kpi-head", html: icon("cal") + "Overdue" }), el("div", { class: "kpi-body" }, [
        el("div", { class: "kpi-value", text: String(late) }),
        el("div", { class: "kpi-note", text: late ? "Needs attention" : "You're on track" }),
      ])]),
    ]));
  }

  // Empty project: offer the standard capstone plan
  function templateCard() {
    var date = el("input", { type: "date", required: true, "aria-label": "Final deadline", min: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    var alertBox = el("div", { class: "alert", role: "alert" });
    return el("form", { class: "card ms-template", onsubmit: async function (e) {
      e.preventDefault();
      alertBox.classList.remove("show");
      try {
        await K.api("/api/milestones/template", { method: "POST", body: { projectId: state.projectId, finalDate: date.value } });
        K.toast("Capstone plan created");
        await load();
      } catch (err) {
        alertBox.textContent = err.message;
        alertBox.classList.add("show");
      }
    } }, [
      el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Start with a capstone plan" }), el("p", { text: "Enter your final submission date and Kowari spaces the eight usual stages before it: topic, proposal, literature review, methodology, build, analysis, draft and final defense. You can edit every date afterwards." })])]),
      alertBox,
      el("div", { class: "ms-template-row" }, [el("label", { class: "data-select" }, [el("span", { class: "muted", text: "Final deadline" }), el("span", { class: "input" }, [date])]), el("button", { class: "btn btn-accent", type: "submit", html: icon("spark") + "Create plan" })]),
    ]);
  }

  function addForm() {
    var title = el("input", { type: "text", name: "title", maxlength: "140", placeholder: "e.g. Submit ethics approval form", "aria-label": "Milestone title" });
    var date = el("input", { type: "date", name: "due", "aria-label": "Due date" });
    var who = peopleSelect("", "Responsible");
    var alertBox = el("div", { class: "alert", role: "alert" });
    return el("form", { class: "card ms-add", onsubmit: async function (e) {
      e.preventDefault();
      alertBox.classList.remove("show");
      if (!title.value.trim()) { alertBox.textContent = "Give the milestone a title."; alertBox.classList.add("show"); return title.focus(); }
      try {
        await K.api("/api/milestones", { method: "POST", body: { projectId: state.projectId, title: title.value, dueDate: date.value || null, assigneeEmail: who.value || null } });
        K.toast("Milestone added");
        await load();
      } catch (err) {
        alertBox.textContent = err.message;
        alertBox.classList.add("show");
      }
    } }, [
      el("h2", { class: "ms-add-title", text: "Add a milestone" }),
      alertBox,
      el("div", { class: "ms-add-row" }, [el("span", { class: "input grow" }, [title]), el("span", { class: "input" }, [date]), who, el("button", { class: "btn btn-primary", type: "submit", html: icon("plus") + "Add" })]),
    ]);
  }

  function editRow(item, m) {
    var title = el("input", { type: "text", value: m.title, maxlength: "140", "aria-label": "Title" });
    var desc = el("textarea", { rows: "2", maxlength: "1000", "aria-label": "Notes", placeholder: "Notes (optional)" });
    desc.value = m.description || "";
    var date = el("input", { type: "date", value: m.dueDate || "", "aria-label": "Due date" });
    var who = peopleSelect(m.assigneeEmail || "");
    item.replaceChildren(el("form", { class: "ms-edit", onsubmit: function (e) {
      e.preventDefault();
      save(m.id, { title: title.value, description: desc.value, dueDate: date.value || null, assigneeEmail: who.value || null }, "Milestone updated");
    } }, [
      el("span", { class: "input" }, [title]), desc,
      el("div", { class: "ms-add-row" }, [el("span", { class: "input" }, [date]), who]),
      el("div", { class: "card-actions" }, [
        el("button", { class: "btn btn-primary btn-sm", type: "submit", text: "Save" }),
        el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: load }),
        el("button", { class: "btn btn-ghost btn-sm danger", type: "button", html: icon("trash") + "Delete", onclick: async function () {
          try {
            await K.api("/api/milestones/" + m.id, { method: "DELETE" });
            K.toast("Milestone deleted");
            await load();
          } catch (err) { K.toast(err.message); }
        } }),
      ]),
    ]));
    title.focus();
  }

  function milestoneItem(m) {
    var done = m.status === "done";
    var due = m.dueDate ? relative(m.dueDate, done) : null;
    var check = el("input", { type: "checkbox", checked: done, "aria-label": "Mark “" + m.title + "” as done" });
    check.addEventListener("change", function () { save(m.id, { status: check.checked ? "done" : "todo" }, check.checked ? "Nice, marked done" : "Marked not done"); });
    var status = el("select", { class: "ms-status s-" + m.status, "aria-label": "Status of " + m.title });
    Object.keys(STATUS).forEach(function (k) { status.append(el("option", { value: k, text: STATUS[k], selected: k === m.status })); });
    status.addEventListener("change", function () { save(m.id, { status: status.value }); });

    var item = el("li", { class: "ms-item" + (done ? " done" : "") + (due && due.tone === "late" ? " late" : "") });
    item.append(
      el("span", { class: "ms-dot", "aria-hidden": "true" }),
      el("div", { class: "ms-main" }, [
        el("label", { class: "ms-title" }, [check, el("span", { text: m.title })]),
        m.description ? el("p", { class: "ms-desc", text: m.description }) : null,
        el("div", { class: "ms-meta" }, [
          due ? el("span", { class: "ms-due " + due.tone, html: icon("cal") }, [m.dueDate && !done && due.tone !== "late" ? formatDay(m.dueDate) + " · " + due.text : due.text]) : el("span", { class: "ms-due muted", text: "No date" }),
          m.assigneeEmail ? el("span", { class: "member-chip" }, [personAvatar(m.assigneeEmail), el("span", { text: personName(m.assigneeEmail) })]) : null,
        ]),
      ]),
      el("div", { class: "ms-actions" }, [status, el("button", { class: "icon-btn", type: "button", "aria-label": "Edit " + m.title, html: icon("edit"), onclick: function () { editRow(item, m); } })])
    );
    return item;
  }

  function render() {
    var d = state.data;
    renderSummary(d.milestones);
    body.replaceChildren();
    if (!d.milestones.length) body.append(templateCard());
    body.append(addForm());
    if (d.milestones.length) {
      body.append(el("ol", { class: "ms-list", "aria-label": "Milestones for " + d.project.title }, d.milestones.map(milestoneItem)));
    }
    if (d.people.length < 2) {
      body.append(el("p", { class: "hint" }, ["Assign milestones to teammates by adding them to this project on the ", el("a", { href: "/projects", text: "Projects page" }), "."]));
    }
  }

  async function load() {
    state.data = await K.api("/api/milestones?project=" + encodeURIComponent(state.projectId));
    render();
  }

  async function init() {
    var projects = await K.api("/api/projects");
    var all = projects.owned.concat(projects.shared);
    if (!all.length) {
      body.replaceChildren(el("div", { class: "empty" }, [
        el("b", { text: "Create a project first" }),
        "Milestones belong to a project. Create one, then plan its deadlines here.",
        el("a", { class: "btn btn-accent btn-sm", href: "/projects", html: icon("plus") + "Create a project" }),
      ]));
      return;
    }
    select.replaceChildren();
    if (projects.owned.length) select.append(el("optgroup", { label: "Your projects" }, projects.owned.map(function (p) { return el("option", { value: p.id, text: p.title }); })));
    if (projects.shared.length) select.append(el("optgroup", { label: "Shared with you" }, projects.shared.map(function (p) { return el("option", { value: p.id, text: p.title + " (" + p.owner.name + ")" }); })));
    if (!all.some(function (p) { return p.id === state.projectId; })) state.projectId = all[0].id;
    select.value = state.projectId;
    picker.hidden = false;
    select.addEventListener("change", function () {
      state.projectId = select.value;
      history.replaceState(null, "", "/milestones?project=" + encodeURIComponent(state.projectId));
      load();
    });
    await load();
  }

  init().catch(function (err) { body.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load milestones" }), err.message])); });
})();
