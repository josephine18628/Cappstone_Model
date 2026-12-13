// Finish an email change from the link sent to the new address
(function () {
  var box = document.querySelector(".confirm-box");
  var token = new URLSearchParams(location.search).get("token") || "";

  function show(title, text, link) {
    box.replaceChildren();
    var head = document.createElement("div");
    var h1 = document.createElement("h1");
    h1.textContent = title;
    var p = document.createElement("p");
    p.className = "sub";
    p.textContent = text;
    head.append(h1, p);
    box.append(head);
    if (link) {
      var a = document.createElement("a");
      a.className = "btn btn-primary btn-block";
      a.href = link.href;
      a.textContent = link.text;
      box.append(a);
    }
  }

  (async function () {
    if (!token) return show("Link incomplete", "Open the full link from the confirmation email.");
    var me = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (!me.ok) {
      return show("Log in to confirm", "Log in to the account that asked for this change, and we'll finish confirming your new email.", {
        href: "/login?next=" + encodeURIComponent("/confirm-email?token=" + token), text: "Log in",
      });
    }
    var res = await fetch("/api/account/email/confirm", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: token }) });
    var body = await res.json().catch(function () { return {}; });
    if (res.ok) return show("Email updated", "Your account now uses " + body.email + ".", { href: "/settings", text: "Back to Settings" });
    show("Couldn't confirm", body.error || "Something went wrong.", { href: "/settings", text: "Go to Settings" });
  })();
})();
