// Settings → GitHub: connect or disconnect GitHub, and give Kowari access to more repositories
(function () {
  var K = window.Kowari;
  var el = K.el;
  var root = document.querySelector("[data-github]");
  if (!root) return;
  var card = root.closest("section");

  // Back from GitHub: ?github=connected | installed | error&reason=
  var q = new URLSearchParams(location.search);
  var back = q.get("github");
  if (back) {
    K.toast(back === "connected" ? "GitHub connected" : back === "installed" ? "Kowari's access on GitHub was updated" : "GitHub: " + (q.get("reason") || "the connection didn't complete"));
    try { q.delete("github"); q.delete("reason"); history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); } catch (e) {}
    if (card) setTimeout(function () { card.scrollIntoView({ behavior: "smooth" }); }, 300);
  }

  function draw(a) {
    if (!a.available) {
      if (card) card.hidden = true;
      return;
    }
    if (!a.connected) {
      root.replaceChildren(
        el("p", { class: "muted", text: "Connect GitHub to create a repository for a project, read its code and commit changes from Kowari (Code tab), and let your agents do the same." }),
        el("div", { class: "card-actions" }, [el("a", { class: "btn btn-primary btn-sm", href: "/api/github/connect?return=" + encodeURIComponent("/settings#github"), html: K.brand("github") + "Connect GitHub" })]),
      );
      return;
    }
    var off = el("button", { type: "button", class: "btn btn-ghost btn-sm danger-text", text: "Disconnect" });
    off.addEventListener("click", function () {
      if (off.dataset.sure !== "1") { off.dataset.sure = "1"; off.textContent = "Click to confirm"; setTimeout(function () { off.dataset.sure = ""; off.textContent = "Disconnect"; }, 4000); return; }
      K.api("/api/github/account", { method: "DELETE" }).then(function () { K.toast("GitHub disconnected"); load(); }).catch(function (e) { K.toast(e.message); });
    });
    root.replaceChildren(
      el("div", { class: "gh-who" }, [
        a.avatar ? el("img", { class: "avatar sm", src: a.avatar, alt: "" }) : null,
        el("div", {}, [el("b", { text: a.name || a.login }), el("span", { class: "muted small", text: "@" + a.login + " · connected " + new Date(a.connectedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) })]),
        el("span", { class: "spacer" }),
        off,
      ].filter(Boolean)),
      a.problem ? el("p", { class: "notice warn", text: a.problem }) : null,
      a.installed === false
        ? el("p", { class: "notice warn" }, ["Kowari isn't installed on your GitHub account yet, so it can't reach any repositories. ", el("a", { class: "brand-link", href: a.installUrl, target: "_blank", rel: "noopener noreferrer", html: K.brand("github") + "Install Kowari on GitHub" }), "."])
        : el("p", { class: "muted small" }, [
          "Kowari can use the repositories you chose on " + (a.installations || []).map(function (i) { return i.account; }).join(", ") + ". ",
          el("a", { href: a.installUrl, target: "_blank", rel: "noopener noreferrer", text: "Change which repositories" }), ".",
        ]),
    );
  }

  function load() { K.api("/api/github/account").then(draw).catch(function (e) { root.replaceChildren(el("p", { class: "muted", text: e.message })); }); }
  K.user.then(function (u) { if (u) load(); });
})();
