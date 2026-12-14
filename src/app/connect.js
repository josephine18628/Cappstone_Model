// OAuth consent: an app (Claude, ChatGPT, an IDE…) asks to work in this person's Kowari account
(function () {
  var K = window.Kowari;
  var el = K.el;
  var root = document.getElementById("connect");
  var q = new URLSearchParams(location.search);
  if (!q.get("client_id")) { location.replace("/settings#agents"); return; }

  var CAN = [
    ["doc", "Create documents from templates, read them, and write in them (text, images, diagrams)"],
    ["search", "Search papers and datasets, and read papers' conclusions and limitations"],
    ["bookmark", "Save papers to your library and collections"],
    ["folder", "See your projects and manage their milestones"],
    ["shapes", "Create and edit diagrams"],
  ];

  K.user.then(async function (user) {
    if (!user) return;
    try {
      var client = await K.api("/api/oauth/client?client_id=" + encodeURIComponent(q.get("client_id")) + "&redirect_uri=" + encodeURIComponent(q.get("redirect_uri") || ""));
      var decide = async function (approve, btn) {
        root.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
        btn.textContent = approve ? "Connecting…" : "Cancelling…";
        try {
          var res = await K.api("/api/oauth/approve", { method: "POST", body: {
            approve: approve, client_id: q.get("client_id"), redirect_uri: q.get("redirect_uri"), code_challenge: q.get("code_challenge"), state: q.get("state") || undefined,
          } });
          if (approve) root.replaceChildren(el("div", { class: "connect-done" }, [el("span", { class: "ff-done-icon", html: K.icon("check") }), el("h1", { text: "Connected" }), el("p", { class: "muted", text: "Returning you to " + client.name + "…" })]));
          location.href = res.redirect;
        } catch (err) {
          K.toast(err.message);
          root.querySelectorAll("button").forEach(function (b) { b.disabled = false; });
        }
      };
      var allow = el("button", { type: "button", class: "btn btn-primary", text: "Allow" });
      var deny = el("button", { type: "button", class: "btn btn-ghost", text: "Cancel" });
      allow.addEventListener("click", function () { decide(true, allow); });
      deny.addEventListener("click", function () { decide(false, deny); });
      root.replaceChildren(
        el("div", { class: "connect-logos", "aria-hidden": "true" }, [window.KowariAgents.tile(client.name, 48), el("span", { class: "connect-path" }, [el("i"), el("i"), el("i")]), el("span", { class: "agent-logo agent-kowari" }, [el("img", { src: "/assets/images/logos/favicon.svg", alt: "" })])]),
        el("h1", {}, [el("b", { text: client.name }), " wants to use your Kowari account"]),
        el("p", { class: "muted", text: "Signed in as " + user.name + " (" + user.email + "). It will act as you, with the same access you have." }),
        el("ul", { class: "connect-list" }, CAN.map(function (c) { return el("li", {}, [el("span", { html: K.icon(c[0]) }), el("span", { text: c[1] })]); })),
        el("p", { class: "connect-note" }, ["It can't use the Idea Coach or see your idea chats. Every change it makes shows in the document's history, and you can disconnect it any time in ", el("a", { href: "/settings#agents", text: "Settings → Agents" }), "."]),
        el("p", { class: "muted small", text: "You'll return to " + client.redirectHost + "." }),
        el("div", { class: "card-actions" }, [deny, el("span", { class: "spacer" }), allow]),
      );
      allow.focus();
    } catch (err) {
      root.replaceChildren(el("h1", { text: "Can't connect" }), el("p", { class: "muted", text: err.message }));
    }
  });
})();
