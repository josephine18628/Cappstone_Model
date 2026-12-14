// The "+" people panel for a project: search teammates by name or email and add them as a teammate
// or as the project's supervisor, invite someone new by email, change roles and remove people.
//   KowariPeople.open(anchorButton, { projectId, projectTitle, members, onChange })
// members: [{ email, name, avatar, status, role }] as the projects API returns them.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var ROLE = { member: "Teammate", supervisor: "Supervisor" };
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var open = null;

  function close() {
    if (!open) return;
    open.pop.remove();
    document.removeEventListener("pointerdown", open.outside, true);
    document.removeEventListener("keydown", open.keys, true);
    window.removeEventListener("resize", open.place);
    var back = open.anchor;
    var done = open.onClose;
    open = null;
    if (back && back.focus) back.focus();
    if (done) done();
  }

  function place(pop, anchor) {
    if (window.innerWidth < 640) { pop.classList.add("sheet"); pop.style.left = pop.style.top = ""; return; }
    pop.classList.remove("sheet");
    var a = anchor.getBoundingClientRect();
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var top = a.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 8);
    pop.style.top = top + "px";
    pop.style.left = Math.min(Math.max(8, a.right - w), window.innerWidth - w - 8) + "px";
  }

  function avatar(p) {
    return p.avatar ? K.avatarEl(p.avatar, p.name || p.email, "sm") : el("span", { class: "avatar sm", text: (p.name || p.email || "?").charAt(0).toUpperCase() });
  }

  function openPanel(anchor, given) {
    if (open && open.anchor === anchor) { close(); return; }
    close();
    // Remember whether anything changed, so the page reloads its people when the panel closes
    var changed = false;
    var opts = Object.assign({}, given, { onChange: function () { changed = true; if (given.onChange) given.onChange(); } });
    var members = (opts.members || []).slice();
    var team = null;
    var role = "member";
    var busy = false;
    var canInvite = K.can("team");

    var search = el("input", { type: "search", placeholder: "Name or email", "aria-label": "Find people to add", autocomplete: "off" });
    var roleBtns = Object.keys(ROLE).map(function (r) {
      var b = el("button", { type: "button", role: "radio", class: "pp-role", "data-role": r, text: "As " + ROLE[r].toLowerCase() });
      b.addEventListener("click", function () { role = r; paintRole(); search.focus(); });
      return b;
    });
    var results = el("div", { class: "pp-results", role: "listbox", "aria-label": "People you can add" });
    var current = el("div", { class: "pp-current" });
    var pop = el("div", { class: "pp-pop", role: "dialog", "aria-label": "People on " + opts.projectTitle }, [
      el("div", { class: "pp-head" }, [
        el("b", { text: "Add people" }),
        el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x"), onclick: close }),
      ]),
      el("label", { class: "input pp-search" }, [el("span", { html: K.icon("search") }), search]),
      el("div", { class: "pp-roles", role: "radiogroup", "aria-label": "Add them as" }, roleBtns),
      el("p", { class: "pp-hint muted small" }),
      results,
      el("div", { class: "pp-section" }, [el("span", { class: "muted small", text: "On this project" })]),
      current,
      el("a", { class: "pp-team-link small", href: "/team", text: "Manage your team" }),
    ]);

    function paintRole() {
      roleBtns.forEach(function (b) { var on = b.getAttribute("data-role") === role; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
      pop.querySelector(".pp-hint").textContent = role === "supervisor"
        ? "Supervisors can read everything in the project and review documents with verdicts and tags."
        : "Teammates work on tasks, documents, notes and messages.";
    }

    function add(email, isNew) {
      if (busy) return;
      busy = true;
      var req = isNew
        ? K.api("/api/team/invites", { method: "POST", body: { email: email, projectIds: [opts.projectId], projectRole: role } }).then(function (r) {
          K.toast(r.invite.emailStatus === "sent" ? "Invite sent to " + email : "Invite created. Share the link from the Team page if the email doesn't arrive.");
          members.push({ email: email, name: null, avatar: null, status: "invited", role: role });
        })
        : K.api("/api/projects/" + encodeURIComponent(opts.projectId) + "/members", { method: "POST", body: { email: email, role: role } }).then(function () {
          var t = (team.members.filter(function (m) { return m.email === email; })[0]) || { email: email };
          members.push({ email: email, name: t.name || null, avatar: t.avatar || null, status: t.name ? "member" : "invited", role: role });
          K.toast((t.name || email) + " added as " + ROLE[role].toLowerCase());
        });
      req.then(function () { search.value = ""; paint(); if (opts.onChange) opts.onChange(); })
        .catch(function (e) { K.toast(e.message); })
        .then(function () { busy = false; search.focus(); });
    }

    function setRole(m, r) {
      K.api("/api/projects/" + encodeURIComponent(opts.projectId) + "/members", { method: "POST", body: { email: m.email, role: r } }).then(function () {
        m.role = r; paint(); if (opts.onChange) opts.onChange();
        K.toast((m.name || m.email) + " is now " + (r === "supervisor" ? "the supervisor" : "a teammate"));
      }).catch(function (e) { K.toast(e.message); });
    }

    function remove(m) {
      K.api("/api/projects/" + encodeURIComponent(opts.projectId) + "/members?email=" + encodeURIComponent(m.email), { method: "DELETE" }).then(function () {
        members = members.filter(function (x) { return x !== m; }); paint(); if (opts.onChange) opts.onChange();
        K.toast((m.name || m.email) + " removed from the project");
      }).catch(function (e) { K.toast(e.message); });
    }

    var active = 0;
    function options() {
      if (!team) return [];
      var q = search.value.trim().toLowerCase();
      var on = {};
      members.forEach(function (m) { on[m.email] = true; });
      var people = team.members.map(function (m) { return { email: m.email, name: m.name, avatar: m.avatar, kind: "member" }; })
        .concat(team.invites.filter(function (i) { return !i.expired; }).map(function (i) { return { email: i.email, name: null, avatar: null, kind: "invited" }; }))
        .filter(function (p) { return !on[p.email]; })
        .filter(function (p) {
          if (!q) return true;
          var words = (p.name || "").toLowerCase().split(/\s+/);
          return p.email.indexOf(q) === 0 || (p.name || "").toLowerCase().indexOf(q) === 0 || words.some(function (w) { return w.indexOf(q) === 0; });
        });
      // Someone new, by email
      if (q && EMAIL.test(q) && !people.some(function (p) { return p.email === q; }) && !on[q]) people.push({ email: q, name: null, kind: "new" });
      return people.slice(0, 8);
    }

    function paint() {
      var list = options();
      active = Math.min(active, Math.max(0, list.length - 1));
      if (!team) results.replaceChildren(el("p", { class: "muted small pp-empty", text: "Loading your team…" }));
      else if (!list.length) {
        var q = search.value.trim();
        results.replaceChildren(el("p", { class: "muted small pp-empty", text:
          q ? (canInvite ? "No one matches. Type their full email to invite them." : "No one on your team matches.")
            : team.members.length || team.invites.length ? "Everyone on your team is already here. Type an email to invite someone new." : (canInvite ? "Type an email to invite someone to this project." : "Your team is empty.") }));
      } else {
        results.replaceChildren.apply(results, list.map(function (p, i) {
          var isNew = p.kind === "new";
          if (isNew && !canInvite) return null;
          var row = el("button", { type: "button", role: "option", class: "pp-row" + (i === active ? " active" : ""), "aria-selected": String(i === active) }, [
            isNew ? el("span", { class: "avatar sm pp-new", html: K.icon("plus") }) : avatar(p),
            el("span", { class: "pp-who" }, [el("b", { text: isNew ? "Invite " + p.email : p.name || p.email }), el("small", { class: "muted", text: isNew ? "They'll get an email to join your team" : p.kind === "invited" ? p.email + " · invite pending" : p.email })]),
            el("span", { class: "pp-add", text: "Add" }),
          ]);
          row.addEventListener("click", function () { add(p.email, isNew); });
          row.addEventListener("mousemove", function () { if (active !== i) { active = i; paint(); } });
          return row;
        }).filter(Boolean));
      }
      current.replaceChildren.apply(current, members.length ? members.map(function (m) {
        var sel = el("select", { class: "pp-role-select", "aria-label": "Role for " + (m.name || m.email) }, Object.keys(ROLE).map(function (r) {
          var o = el("option", { value: r, text: ROLE[r] });
          if ((m.role || "member") === r) o.selected = true;
          return o;
        }));
        sel.addEventListener("change", function () { setRole(m, sel.value); });
        return el("div", { class: "pp-member" + (m.role === "supervisor" ? " supervisor" : "") }, [
          avatar(m),
          el("span", { class: "pp-who" }, [el("b", { text: m.name || m.email }), el("small", { class: "muted", text: m.status === "invited" ? "Invite pending" : m.email })]),
          sel,
          el("button", { type: "button", class: "icon-btn", "aria-label": "Remove " + (m.name || m.email), title: "Remove from project", html: K.icon("x"), onclick: function () { remove(m); } }),
        ]);
      }) : [el("p", { class: "muted small pp-empty", text: "Just you so far." })]);
      if (open) open.place();
    }

    search.addEventListener("input", function () { active = 0; paint(); });
    search.addEventListener("keydown", function (e) {
      var list = options().filter(function (p) { return p.kind !== "new" || canInvite; });
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(list.length - 1, active + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
      else if (e.key === "Enter") { e.preventDefault(); var p = list[active]; if (p) add(p.email, p.kind === "new"); }
    });

    var outside = function (e) { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    var keys = function (e) { if (e.key === "Escape") { e.preventDefault(); close(); } };
    open = { pop: pop, anchor: anchor, outside: outside, keys: keys, place: function () { place(pop, anchor); }, onClose: function () { if (changed && opts.onClose) opts.onClose(); } };
    document.body.append(pop);
    paintRole();
    paint();
    place(pop, anchor);
    setTimeout(function () {
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", keys, true);
    });
    window.addEventListener("resize", open.place);
    search.focus();
    K.api("/api/team").then(function (t) { team = t; paint(); }).catch(function () { team = { members: [], invites: [] }; paint(); });
  }

  // The charcoal "+" button that opens the panel
  function button(opts) {
    var b = el("button", { type: "button", class: "pp-plus", "aria-label": "Add people to " + opts.projectTitle, title: "Add people", "aria-haspopup": "dialog", html: K.icon("plus") });
    b.addEventListener("click", function () { openPanel(b, opts); });
    return b;
  }

  window.KowariPeople = { open: openPanel, button: button, close: close };
})();
