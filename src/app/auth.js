// Login and sign-up forms: post to the auth API, then go to the dashboard.
(function () {
  var form = document.querySelector("form[data-auth]");
  if (!form) return;
  var mode = form.getAttribute("data-auth");
  var alertBox = form.querySelector(".alert");
  var submit = form.querySelector("button[type=submit]");
  var submitText = submit.textContent;
  var field = function (name) { return form.elements.namedItem(name); };

  form.querySelectorAll(".toggle").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var input = btn.parentNode.querySelector("input");
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
      btn.querySelector("use").setAttribute("href", show ? "#i-eye-off" : "#i-eye");
    });
  });

  form.querySelectorAll("input").forEach(function (input) {
    input.addEventListener("input", function () {
      input.closest(".input") && input.closest(".input").classList.remove("invalid");
    });
  });

  function showError(message, field) {
    alertBox.textContent = message;
    alertBox.classList.add("show");
    var input = field && form.querySelector('[name="' + field + '"]');
    if (input) {
      input.closest(".input").classList.add("invalid");
      input.focus();
    }
  }

  function validate(data) {
    if (mode === "signup" && !data.name) return ["Enter your full name.", "name"];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return ["Enter a valid email address.", "email"];
    if (!data.password) return ["Enter your password.", "password"];
    if (mode === "signup" && data.password.length < 8) return ["Password must be at least 8 characters.", "password"];
    return null;
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    alertBox.classList.remove("show");
    form.querySelectorAll(".invalid").forEach(function (el) { el.classList.remove("invalid"); });

    var data = {
      email: field("email").value.trim(),
      password: field("password").value,
    };
    if (mode === "signup") data.name = field("name").value.trim();
    if (mode === "login") data.remember = field("remember").checked;

    var problem = validate(data);
    if (problem) return showError(problem[0], problem[1]);

    submit.disabled = true;
    submit.textContent = mode === "signup" ? "Creating account…" : "Logging in…";
    try {
      var res = await fetch("/api/auth/" + mode, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(data),
      });
      var body = await res.json().catch(function () { return {}; });
      if (res.ok) {
        window.location.href = "/dashboard";
        return;
      }
      showError(body.error || "Something went wrong. Please try again.", body.field);
    } catch (err) {
      showError("Can't reach Kowari right now. Check your connection and try again.");
    }
    submit.disabled = false;
    submit.textContent = submitText;
  });
})();
