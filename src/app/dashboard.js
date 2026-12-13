// Dashboard: load the signed-in user, user menu, mobile sidebar and log out.
(function () {
  var app = document.querySelector(".app");

  document.querySelectorAll("[data-ticks]").forEach(function (row) {
    var on = Number(row.getAttribute("data-ticks"));
    for (var i = 0; i < 40; i++) {
      var tick = document.createElement("i");
      if (i < on) tick.className = "on";
      row.appendChild(tick);
    }
  });

  function setUser(user) {
    var parts = user.name.trim().split(/\s+/);
    var initials = (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
    var values = { name: user.name, first: parts[0], email: user.email, initials: initials };
    document.querySelectorAll("[data-user]").forEach(function (el) {
      el.textContent = values[el.getAttribute("data-user")];
    });
    app.classList.remove("loading");
  }

  fetch("/api/auth/me", { credentials: "same-origin" })
    .then(function (res) {
      if (res.status === 401) {
        window.location.replace("/login");
        return null;
      }
      return res.json();
    })
    .then(function (body) {
      if (body && body.user) setUser(body.user);
    })
    .catch(function () {
      app.classList.remove("loading");
    });

  var avatar = document.querySelector(".avatar");
  var dropdown = document.querySelector(".dropdown");
  avatar.addEventListener("click", function (event) {
    event.stopPropagation();
    var open = dropdown.classList.toggle("open");
    avatar.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", function (event) {
    if (!dropdown.contains(event.target)) {
      dropdown.classList.remove("open");
      avatar.setAttribute("aria-expanded", "false");
    }
  });

  var sidebar = document.getElementById("sidebar");
  document.querySelector(".menu-btn").addEventListener("click", function (event) {
    event.stopPropagation();
    sidebar.classList.toggle("open");
  });
  document.addEventListener("click", function (event) {
    if (!sidebar.contains(event.target)) sidebar.classList.remove("open");
  });

  document.querySelector("[data-logout]").addEventListener("click", function () {
    fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).finally(function () {
      window.location.replace("/login");
    });
  });
})();
