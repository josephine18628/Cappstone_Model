// Invite link page: show who sent it, then accept (signed in) or send the visitor to sign up / log in and back.
(function () {
  var box = document.querySelector(".invite-box");
  var token = new URLSearchParams(location.search).get("token") || "";
  var back = "/invite?token=" + encodeURIComponent(token);

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "class") node.className = attrs[k];
      else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.append(c); });
    return node;
  }

  function show(title, text, actions) {
    box.replaceChildren(
      el("div", {}, [el("h1", { text: title }), el("p", { class: "sub", text: text })]),
      actions ? el("div", { class: "invite-actions" }, actions) : null
    );
  }

  async function getJson(url, options) {
    var res = await fetch(url, Object.assign({ credentials: "same-origin" }, options || {}));
    var body = await res.json().catch(function () { return {}; });
    return { ok: res.ok, status: res.status, body: body };
  }

  async function accept(button) {
    button.disabled = true;
    button.textContent = "Joining…";
    var res = await getJson("/api/team/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: token }) });
    if (res.ok) {
      window.location.href = "/team?joined=1";
      return;
    }
    show("Couldn't accept the invite", res.body.error || "Something went wrong. Try again.", [el("a", { class: "btn btn-ghost", href: "/team", text: "Go to Team" })]);
  }

  (async function () {
    if (!token) return show("Invite link incomplete", "Open the full link from your invite email.");
    var info = await getJson("/api/invite-info?token=" + encodeURIComponent(token));
    if (!info.ok) return show("Invite not valid", info.body.error || "This invite link doesn't work.", [el("a", { class: "btn btn-ghost", href: "/", text: "Go to Kowari" })]);
    if (info.body.status === "expired") return show("Invite expired", "Ask " + info.body.inviter + " to send you a new invite.");

    var me = await getJson("/api/auth/me");
    if (info.body.status === "accepted" && me.ok) return show("You're already on the team", "You joined " + info.body.inviter + "'s team.", [el("a", { class: "btn btn-primary", href: "/team", text: "Go to Team" })]);

    var intro = info.body.inviter + " invited you (" + info.body.email + ") to work together on Kowari, the capstone project platform.";
    if (me.ok) {
      var joinBtn = el("button", { class: "btn btn-primary btn-block", type: "button", text: "Accept and join the team" });
      joinBtn.addEventListener("click", function () { accept(joinBtn); });
      return show("Join " + info.body.inviter + "'s team", intro + " You're signed in as " + me.body.user.email + ".", [joinBtn]);
    }
    show("Join " + info.body.inviter + "'s team", intro + " Create a free account or log in to accept.", [
      el("a", { class: "btn btn-primary btn-block", href: "/signup?next=" + encodeURIComponent(back), text: "Create an account" }),
      el("a", { class: "btn btn-ghost btn-block", href: "/login?next=" + encodeURIComponent(back), text: "I already have an account" }),
    ]);
  })();
})();
