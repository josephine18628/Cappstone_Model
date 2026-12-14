// A feedback form from the Kowari team, answered once
(function () {
  var K = window.Kowari;
  var el = K.el;
  var root = document.getElementById("form-root");
  var id = new URLSearchParams(location.search).get("id") || "";

  K.user.then(async function (user) {
    if (!user) return;
    try {
      var data = await K.api("/api/forms/" + encodeURIComponent(id));
      document.title = data.form.title + " | Kowari";
      if (data.answeredAt) {
        root.replaceChildren(el("div", { class: "ff-done" }, [
          el("span", { class: "ff-done-icon", html: K.icon("check") }),
          el("h1", { class: "ff-title", text: data.form.title }),
          el("p", { class: "ff-desc", text: "You've already answered this form. Thank you!" }),
          el("a", { class: "btn btn-ghost", href: "/dashboard", text: "Back to Kowari" }),
        ]));
        return;
      }
      if (data.form.status === "closed") {
        root.replaceChildren(el("div", { class: "ff-done" }, [el("h1", { class: "ff-title", text: data.form.title }), el("p", { class: "ff-desc", text: "This form has closed. Thank you for your interest." }), el("a", { class: "btn btn-ghost", href: "/dashboard", text: "Back to Kowari" })]));
        return;
      }
      window.KowariForm.render(root, data.form, {
        preview: data.preview,
        onSubmit: async function (answers) {
          var res = await fetch("/api/forms/" + encodeURIComponent(id), { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: answers }) });
          var body = await res.json().catch(function () { return {}; });
          if (!res.ok) { var err = new Error(body.error || "Couldn't send your answers."); err.errors = body.errors; throw err; }
          return body;
        },
      });
    } catch (err) {
      root.replaceChildren(el("div", { class: "ff-done" }, [el("h1", { class: "ff-title", text: "Form not available" }), el("p", { class: "ff-desc", text: err.message }), el("a", { class: "btn btn-ghost", href: "/dashboard", text: "Back to Kowari" })]));
    }
  });
})();
