// Projects: create and edit capstone projects, and assign teammates (or pending invitees) to them.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var icon = K.icon;
  var list = document.querySelector(".project-list");
  var sharedWrap = document.querySelector(".shared-wrap");
  var form = document.querySelector(".project-form");
  var newBtn = document.querySelector(".new-project-btn");

  var STAGE_LABELS = { idea: "Idea", proposal: "Proposal", research: "Research", building: "Building", writing: "Writing", submitted: "Submitted" };
  var stages = Object.keys(STAGE_LABELS);
  var team = { members: [], invites: [] };

  function stageSelect(value) {
    var select = el("select", { name: "stage", "aria-label": "Stage" });
    stages.forEach(function (s) { select.append(el("option", { value: s, text: STAGE_LABELS[s], selected: s === value })); });
    return select;
  }
  form.elements.namedItem("stage").replaceWith(stageSelect("idea"));

  function initials(text) {
    var parts = String(text).trim().split(/\s+/);
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }

  function memberChip(project, m, canEdit) {
    var label = m.name || m.email;
    return el("span", { class: "member-chip" + (m.status === "invited" ? " invited" : ""), title: m.email }, [
      m.avatar ? K.avatarEl(m.avatar, m.name || m.email, "xs") : el("span", { class: "avatar xs", text: initials(m.name || m.email) }),
      el("span", { text: label }),
      m.status === "invited" ? el("span", { class: "muted", text: "invited" }) : null,
      canEdit ? el("button", { type: "button", class: "chip-x", "aria-label": "Remove " + label + " from " + project.title, html: icon("x"), onclick: function () {
        K.api("/api/projects/" + project.id + "/members?email=" + encodeURIComponent(m.email), { method: "DELETE" }).then(function () { K.toast(label + " removed from the project"); load(); }).catch(function (e) { K.toast(e.message); });
      } }) : null,
    ]);
  }

  // People who can be added: accepted teammates and pending invites not already on this project
  function assignPicker(project) {
    var assigned = new Set(project.members.map(function (m) { return m.email; }));
    var options = team.members.filter(function (m) { return !assigned.has(m.email); }).map(function (m) { return { email: m.email, label: m.name + " (" + m.email + ")" }; })
      .concat(team.invites.filter(function (i) { return !i.expired && !assigned.has(i.email); }).map(function (i) { return { email: i.email, label: i.email + " (invited)" }; }));
    if (!team.members.length && !team.invites.length) {
      return el("p", { class: "hint" }, ["Invite people on the ", el("a", { href: "/team", text: "Team page" }), " to add them here."]);
    }
    if (!options.length) return el("p", { class: "hint", text: "Everyone on your team is on this project." });
    var select = el("select", { "aria-label": "Add a teammate to " + project.title }, [el("option", { value: "", text: "Add a teammate…" })].concat(options.map(function (o) { return el("option", { value: o.email, text: o.label }); })));
    select.addEventListener("change", function () {
      if (!select.value) return;
      var email = select.value;
      select.disabled = true;
      K.api("/api/projects/" + project.id + "/members", { method: "POST", body: { email: email } }).then(function () { K.toast("Added to " + project.title); load(); }).catch(function (e) { K.toast(e.message); select.disabled = false; });
    });
    return el("label", { class: "assign" }, [el("span", { html: icon("plus") }), select]);
  }

  function editForm(card, project) {
    var title = el("input", { type: "text", value: project.title, maxlength: "140", "aria-label": "Title" });
    var desc = el("textarea", { rows: "3", maxlength: "2000", "aria-label": "Description" });
    desc.value = project.description || "";
    var stage = stageSelect(project.stage);
    card.replaceChildren(el("form", { class: "project-edit", onsubmit: function (e) {
      e.preventDefault();
      K.api("/api/projects/" + project.id, { method: "PATCH", body: { title: title.value, description: desc.value, stage: stage.value } }).then(function () { K.toast("Project updated"); load(); }).catch(function (err) { K.toast(err.message); });
    } }, [
      el("span", { class: "input" }, [title]), desc, stage,
      el("div", { class: "card-actions" }, [el("button", { class: "btn btn-primary btn-sm", type: "submit", text: "Save" }), el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: load })]),
    ]));
    title.focus();
  }

  function projectCard(project, shared) {
    var card = el("article", { class: "card project-card" });
    var milestonesLink = el("a", { class: "btn btn-ghost btn-sm", href: "/milestones?project=" + encodeURIComponent(project.id), html: icon("cal") + "Milestones" });
    var openLink = el("a", { class: "btn btn-primary btn-sm", href: "/project?id=" + encodeURIComponent(project.id), text: "Open" });
    var actions = shared ? el("div", { class: "card-actions" }, [openLink, milestonesLink]) : el("div", { class: "card-actions" }, [
      openLink,
      milestonesLink,
      el("button", { class: "icon-btn", type: "button", "aria-label": "Edit " + project.title, html: icon("edit"), onclick: function () { editForm(card, project); } }),
      el("button", { class: "icon-btn danger", type: "button", "aria-label": "Delete " + project.title, html: icon("trash"), onclick: function () {
        card.prepend(el("div", { class: "confirm-bar" }, [
          el("span", { text: "Delete “" + project.title + "”? This can't be undone." }),
          el("button", { class: "btn btn-sm danger-solid", type: "button", text: "Delete project", onclick: function () {
            K.api("/api/projects/" + project.id, { method: "DELETE" }).then(function () { K.toast("Project deleted"); load(); }).catch(function (e) { K.toast(e.message); });
          } }),
          el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: load }),
        ]));
      } }),
    ]);
    card.append(
      el("div", { class: "card-head" }, [
        el("div", {}, [
          el("div", { class: "project-title-row" }, [el("h2", {}, [el("a", { class: "project-link", href: "/project?id=" + encodeURIComponent(project.id), text: project.title })]), el("span", { class: "pill stage-" + project.stage, text: STAGE_LABELS[project.stage] || project.stage })]),
          shared ? el("p", { text: "Owned by " + project.owner.name }) : el("p", { text: "Updated " + new Date(project.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) }),
        ]),
        actions,
      ]),
      project.description ? el("p", { class: "project-desc", text: project.description }) : null,
      el("div", { class: "member-row" }, [el("span", { class: "muted small", text: project.members.length ? "Team" : "No one assigned yet" })].concat(project.members.map(function (m) { return memberChip(project, m, !shared); }))),
      shared ? null : assignPicker(project)
    );
    return card;
  }

  async function load() {
    var data = await K.api("/api/projects");
    team = await K.api("/api/team").catch(function () { return { members: [], invites: [] }; });
    list.replaceChildren();
    if (!data.owned.length) {
      list.append(el("div", { class: "empty" }, [
        el("b", { text: "No projects yet" }),
        "Create your first project, or save an idea as a project. You can invite teammates now and add them to projects later.",
        el("div", { class: "card-actions" }, [
          el("button", { class: "btn btn-accent btn-sm", type: "button", html: icon("plus") + "New project", onclick: openForm }),
          el("a", { class: "btn btn-ghost btn-sm", href: "/team", html: icon("users") + "Invite teammates" }),
        ]),
      ]));
    } else {
      data.owned.forEach(function (p) { list.append(projectCard(p, false)); });
    }
    sharedWrap.replaceChildren();
    if (data.shared.length) {
      sharedWrap.append(el("h2", { class: "section-title", text: "Shared with you" }));
      data.shared.forEach(function (p) { sharedWrap.append(projectCard(p, true)); });
    }
  }

  function openForm() {
    form.hidden = false;
    form.elements.namedItem("title").focus();
  }
  newBtn.addEventListener("click", openForm);
  form.querySelector(".cancel").addEventListener("click", function () { form.hidden = true; form.reset(); });
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    var alertBox = form.querySelector(".alert");
    alertBox.classList.remove("show");
    try {
      await K.api("/api/projects", { method: "POST", body: { title: form.elements.namedItem("title").value, description: form.elements.namedItem("description").value, stage: form.elements.namedItem("stage").value } });
      form.reset();
      form.hidden = true;
      K.toast("Project created");
      await load();
    } catch (err) {
      alertBox.textContent = err.message;
      alertBox.classList.add("show");
    }
  });

  load().catch(function (err) { list.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load projects" }), err.message])); });
})();
