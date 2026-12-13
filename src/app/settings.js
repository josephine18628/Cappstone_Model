// Settings: DiceBear profile picture, name, email (confirmed by link), password and other sessions.
(function () {
  var K = window.Kowari;
  var el = K.el;

  var STYLES = [
    ["open-peeps", "Open Peeps"], ["notionists", "Notionists"], ["lorelei", "Lorelei"], ["adventurer", "Adventurer"],
    ["avataaars", "Avataaars"], ["micah", "Micah"], ["personas", "Personas"], ["big-smile", "Big Smile"],
    ["thumbs", "Thumbs"], ["fun-emoji", "Fun Emoji"], ["bottts-neutral", "Robots"], ["croodles", "Croodles"],
  ];
  var me = null;
  var saved = null;
  var choice = null;
  var style = "open-peeps";
  var seeds = [];

  var big = document.querySelector(".avatar-big");
  var caption = document.querySelector(".avatar-caption");
  var styleBox = document.querySelector(".avatar-styles");
  var grid = document.querySelector(".avatar-grid");
  var saveBtn = document.querySelector(".save-avatar");

  function randomSeeds(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(Math.random().toString(36).slice(2, 10));
    return out;
  }

  function same(a, b) {
    return a && b && a.style === b.style && a.seed === b.seed;
  }

  function renderBig() {
    var shown = choice || saved;
    big.replaceChildren(el("img", { src: K.avatarUrl(shown, 192), alt: "Your profile picture", width: "96", height: "96" }));
    var label = (STYLES.find(function (s) { return s[0] === shown.style; }) || [0, shown.style])[1];
    caption.textContent = same(choice, saved) || !choice ? label + " · current" : label + " · not saved yet";
    saveBtn.disabled = !choice || same(choice, saved);
  }

  function renderStyles() {
    styleBox.replaceChildren.apply(styleBox, STYLES.map(function (s) {
      var on = s[0] === style;
      return el("button", { type: "button", class: "chip" + (on ? " on" : ""), "aria-pressed": String(on), text: s[1], onclick: function () {
        style = s[0];
        // Keep the current seed first so a style change shows "you, in another style"
        seeds = [(choice || saved).seed].concat(randomSeeds(11));
        renderStyles();
        renderGrid();
      } });
    }));
  }

  function renderGrid() {
    grid.replaceChildren.apply(grid, seeds.map(function (seed) {
      var option = { style: style, seed: seed };
      var selected = same(option, choice || saved);
      var btn = el("button", { type: "button", class: "avatar-option" + (selected ? " selected" : ""), role: "radio", "aria-checked": String(selected), "aria-label": "Picture option" }, [
        el("img", { src: K.avatarUrl(option, 128), alt: "", loading: "lazy", width: "64", height: "64" }),
      ]);
      btn.addEventListener("click", function () {
        choice = option;
        renderGrid();
        renderBig();
      });
      return btn;
    }));
  }

  document.querySelector(".shuffle").addEventListener("click", function () {
    seeds = randomSeeds(12);
    renderGrid();
  });

  saveBtn.addEventListener("click", async function () {
    saveBtn.disabled = true;
    try {
      var res = await K.api("/api/account/avatar", { method: "PUT", body: choice });
      saved = res.avatar;
      choice = null;
      renderBig();
      renderGrid();
      refreshTopbar();
      K.toast("Profile picture saved");
    } catch (err) {
      K.toast(err.message);
      saveBtn.disabled = false;
    }
  });

  function refreshTopbar() {
    var top = document.querySelector(".topbar .avatar");
    if (!top) return;
    var img = el("img", { src: K.avatarUrl(saved, 96), alt: "" });
    img.onload = function () { top.replaceChildren(img); top.classList.add("has-img"); };
  }

  // Small helper for the plain forms
  function handle(form, submit) {
    var alertBox = form.querySelector(".alert");
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      alertBox.classList.remove("show");
      form.querySelectorAll(".invalid").forEach(function (n) { n.classList.remove("invalid"); });
      var button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await submit(form.elements);
      } catch (err) {
        alertBox.textContent = err.message;
        alertBox.classList.add("show");
      }
      button.disabled = false;
    });
    return function fail(message, field) {
      var error = new Error(message);
      if (field && form.elements.namedItem(field)) form.elements.namedItem(field).closest(".input").classList.add("invalid");
      throw error;
    };
  }

  var nameForm = document.querySelector(".name-form");
  handle(nameForm, async function (f) {
    var res = await K.api("/api/account/profile", { method: "PATCH", body: { name: f.namedItem("name").value } });
    document.querySelectorAll('[data-user="name"]').forEach(function (n) { n.textContent = res.name; });
    K.toast("Name saved");
  });

  var emailForm = document.querySelector(".email-form");
  var pendingBox = document.querySelector(".pending-email");
  function renderPending(email) {
    pendingBox.replaceChildren();
    if (!email) return;
    pendingBox.append(el("div", { class: "result warn" }, [
      el("span", { text: "Waiting for you to confirm " + email + ". Check that inbox for the link." }),
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel change", onclick: async function () {
        await K.api("/api/account/email", { method: "DELETE" });
        renderPending(null);
        K.toast("Email change cancelled");
      } }),
    ]));
  }
  handle(emailForm, async function (f) {
    var res = await K.api("/api/account/email", { method: "POST", body: { email: f.namedItem("email").value, password: f.namedItem("password").value } });
    emailForm.reset();
    renderPending(res.pending);
    K.toast("Confirmation link sent to " + res.pending);
  });

  var passwordForm = document.querySelector(".password-form");
  var failPassword = handle(passwordForm, async function (f) {
    if (f.namedItem("next").value.length < 8) failPassword("New password must be at least 8 characters.", "next");
    if (f.namedItem("next").value !== f.namedItem("confirm").value) failPassword("The new passwords don't match.", "confirm");
    await K.api("/api/account/password", { method: "POST", body: { current: f.namedItem("current").value, next: f.namedItem("next").value } });
    passwordForm.reset();
    K.toast("Password changed. Other devices were signed out.");
  });

  document.querySelector(".sign-out-others").addEventListener("click", async function () {
    try {
      var res = await K.api("/api/account/sessions", { method: "DELETE" });
      K.toast(res.signedOut ? "Signed out of " + res.signedOut + " other session" + (res.signedOut === 1 ? "" : "s") : "No other devices were signed in");
    } catch (err) {
      K.toast(err.message);
    }
  });

  K.user.then(function (user) {
    if (!user) return;
    me = user;
    saved = user.avatar;
    style = saved.style;
    seeds = [saved.seed].concat(randomSeeds(11));
    nameForm.elements.namedItem("name").value = user.name;
    document.querySelector(".current-email").textContent = "Current email: " + user.email;
    renderStyles();
    renderGrid();
    renderBig();
    K.api("/api/account/email").then(function (r) { renderPending(r.pending); }).catch(function () {});
  });
})();
