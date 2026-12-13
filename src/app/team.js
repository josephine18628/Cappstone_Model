// Team: invite people by email, manage pending invites and members, accept invites sent to you.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var icon = K.icon;
  var form = document.querySelector(".invite-form");
  var alertBox = form.querySelector(".alert");
  var emailInput = form.elements.namedItem("email");
  var projectBox = document.querySelector(".invite-projects");
  var result = document.querySelector(".invite-result");
  var memberList = document.querySelector(".member-list");
  var pendingWrap = document.querySelector(".pending-wrap");
  var incoming = document.querySelector(".incoming");
  var membershipsCard = document.querySelector(".memberships-card");
  var membershipList = document.querySelector(".membership-list");

  var me = null;

  function initials(name) {
    var parts = String(name || "?").trim().split(/\s+/);
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  function date(ms) {
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function person(name, email, sub, badge, avatar) {
    return el("div", { class: "person" }, [
      avatar ? K.avatarEl(avatar, name || email, "sm") : el("span", { class: "avatar sm", text: name ? initials(name) : email[0].toUpperCase() }),
      el("div", { class: "person-text" }, [el("b", { text: name || email }), el("span", { class: "muted", text: name ? email + (sub ? " · " + sub : "") : sub || "" })]),
      badge || null,
    ]);
  }

  // Confirm in place instead of a browser dialog
  function confirmRow(row, message, label, onConfirm) {
    var original = Array.from(row.childNodes);
    var bar = el("div", { class: "confirm-bar" }, [
      el("span", { text: message }),
      el("button", { class: "btn btn-sm danger-solid", type: "button", text: label, onclick: onConfirm }),
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: function () { row.replaceChildren.apply(row, original); } }),
    ]);
    row.replaceChildren(bar);
  }

  function copyButton(link) {
    return el("button", { class: "btn btn-ghost btn-sm", type: "button", html: icon("link") + "Copy invite link", onclick: function () {
      navigator.clipboard.writeText(link).then(function () { K.toast("Invite link copied"); });
    } });
  }

  async function act(promise, success) {
    try {
      var res = await promise;
      if (success) K.toast(success);
      await load();
      return res;
    } catch (err) {
      K.toast(err.message);
    }
  }

  function renderIncoming(list) {
    incoming.replaceChildren();
    if (!list.length) return;
    incoming.append(el("div", { class: "card incoming-card" }, [
      el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Invites for you" }), el("p", { text: "People who want you on their team." })])]),
    ].concat(list.map(function (inv) {
      var row = el("div", { class: "row" }, [
        person(inv.name, inv.email, "invited you " + date(inv.createdAt), null, inv.avatar),
        el("div", { class: "card-actions" }, [
          el("button", { class: "btn btn-primary btn-sm", type: "button", text: "Accept", onclick: function () { act(K.api("/api/team/invites/" + inv.id + "/accept", { method: "POST" }), "You joined " + inv.name + "'s team"); } }),
          el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Decline", onclick: function () { act(K.api("/api/team/invites/" + inv.id + "/decline", { method: "POST" }), "Invite declined"); } }),
        ]),
      ]);
      return row;
    }))));
  }

  function renderMembers(members) {
    var rows = [el("div", { class: "row" }, [person(me ? me.name : "You", me ? me.email : "", "owner", el("span", { class: "pill muted", text: "You" }), me && me.avatar)])];
    members.forEach(function (m) {
      var row = el("div", { class: "row" });
      row.append(person(m.name, m.email, "joined " + date(m.joinedAt), null, m.avatar), el("button", { class: "btn btn-ghost btn-sm danger", type: "button", text: "Remove", onclick: function () {
        confirmRow(row, "Remove " + m.name + "? They'll also leave your projects.", "Remove", function () { act(K.api("/api/team/members/" + m.id, { method: "DELETE" }), m.name + " removed"); });
      } }));
      rows.push(row);
    });
    if (!members.length) rows.push(el("p", { class: "muted small", text: "No one has joined yet. Invites you send appear below until they're accepted." }));
    memberList.replaceChildren.apply(memberList, rows);
  }

  function renderPending(invites) {
    pendingWrap.replaceChildren();
    if (!invites.length) return;
    pendingWrap.append(el("h3", { class: "sub-title", text: "Pending invites" }));
    invites.forEach(function (inv) {
      var status = inv.expired
        ? el("span", { class: "pill muted", text: "Expired" })
        : inv.emailStatus === "failed"
          ? el("span", { class: "pill warn", text: "Email not delivered" })
          : el("span", { class: "pill muted", text: "Invited " + date(inv.createdAt) });
      var row = el("div", { class: "row" });
      row.append(
        person(null, inv.email, null, status),
        el("div", { class: "card-actions" }, [
          el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Resend", onclick: async function () {
            var res = await act(K.api("/api/team/invites/" + inv.id + "/resend", { method: "POST" }), null);
            if (res) showResult(inv.email, res.emailStatus, res.link, true);
          } }),
          el("button", { class: "btn btn-ghost btn-sm danger", type: "button", text: "Revoke", onclick: function () {
            confirmRow(row, "Revoke the invite to " + inv.email + "? The link will stop working.", "Revoke", function () { act(K.api("/api/team/invites/" + inv.id, { method: "DELETE" }), "Invite revoked"); });
          } }),
        ])
      );
      pendingWrap.append(row);
    });
  }

  function renderMemberships(list) {
    membershipsCard.hidden = !list.length;
    membershipList.replaceChildren.apply(membershipList, list.map(function (m) {
      var row = el("div", { class: "row" });
      row.append(person(m.name, m.email, "since " + date(m.joinedAt), null, m.avatar), el("button", { class: "btn btn-ghost btn-sm danger", type: "button", text: "Leave", onclick: function () {
        confirmRow(row, "Leave " + m.name + "'s team?", "Leave", function () { act(K.api("/api/team/leave", { method: "POST", body: { ownerId: m.ownerId } }), "You left the team"); });
      } }));
      return row;
    }));
  }

  function renderProjectChoices(projects) {
    projectBox.replaceChildren();
    if (!projects.length) {
      projectBox.append(el("p", { class: "hint", html: "" }, ["No projects yet. You can invite people now and add them to a project later from ", el("a", { href: "/projects", text: "Projects" }), "."]));
      return;
    }
    projectBox.append(el("span", { class: "field-label", text: "Add them to projects (optional)" }), el("div", { class: "tags" }, projects.map(function (p) {
      return el("label", { class: "check tag-check" }, [el("input", { type: "checkbox", name: "project", value: p.id }), el("span", { text: p.title })]);
    })));
  }

  function showResult(email, emailStatus, link, resent) {
    result.replaceChildren(emailStatus === "sent"
      ? el("div", { class: "result ok" }, [el("span", { html: icon("check") }), el("span", { text: (resent ? "Invite sent again to " : "Invite sent to ") + email + ". You can also share the link yourself." }), copyButton(link)])
      : el("div", { class: "result warn" }, [el("span", { text: "The invite is saved, but the email to " + email + " couldn't be sent. Share this link with them instead:" }), copyButton(link)]));
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    alertBox.classList.remove("show");
    result.replaceChildren();
    var email = emailInput.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      alertBox.textContent = "Enter a valid email address.";
      alertBox.classList.add("show");
      return emailInput.focus();
    }
    var projectIds = Array.from(form.querySelectorAll('input[name="project"]:checked')).map(function (c) { return c.value; });
    var button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = "Sending…";
    try {
      var res = await K.api("/api/team/invites", { method: "POST", body: { email: email, projectIds: projectIds } });
      form.reset();
      showResult(res.invite.email, res.invite.emailStatus, res.link, false);
      await load();
    } catch (err) {
      alertBox.textContent = err.message;
      alertBox.classList.add("show");
    }
    button.disabled = false;
    button.textContent = "Send invite";
  });

  async function load() {
    var data = await K.api("/api/team");
    renderIncoming(data.incoming);
    renderMembers(data.members);
    renderPending(data.invites);
    renderMemberships(data.memberships);
    K.api("/api/projects").then(function (p) { renderProjectChoices(p.owned); }).catch(function () {});
  }

  K.user.then(function (user) {
    me = user;
    load().catch(function (err) { memberList.replaceChildren(el("p", { class: "muted", text: err.message })); });
  });
  if (new URLSearchParams(location.search).get("joined")) {
    K.toast("You joined the team");
    history.replaceState(null, "", "/team");
  }
})();
