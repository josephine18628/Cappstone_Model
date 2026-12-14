// Draws a feedback form for someone to answer: one page at a time (page-break blocks split it),
// required questions checked before moving on, keyboard friendly. Used by /form and the builder's preview.
(function () {
  var K = window.Kowari;
  var el = K.el;

  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>';

  // Split blocks into pages at page breaks (empty pages are dropped)
  function pages(blocks) {
    var out = [[]];
    blocks.forEach(function (b) {
      if (b.type === "page") out.push([]);
      else out[out.length - 1].push(b);
    });
    return out.filter(function (p) { return p.length; });
  }

  var QUESTION = { short: 1, long: 1, email: 1, number: 1, choice: 1, checkboxes: 1, dropdown: 1, rating: 1, scale: 1, date: 1 };

  function render(root, form, opts) {
    opts = opts || {};
    var answers = {};
    var errors = {};
    var pageList = pages(form.blocks);
    var page = 0;

    function fieldFor(b) {
      var name = "q-" + b.id;
      var set = function (v) { answers[b.id] = v; if (errors[b.id]) { delete errors[b.id]; var e = root.querySelector('[data-error="' + b.id + '"]'); if (e) e.textContent = ""; } };
      var v = answers[b.id];
      switch (b.type) {
        case "short": case "email": case "number": case "date": {
          var input = el("input", { class: "ff-input", id: name, type: b.type === "short" ? "text" : b.type, placeholder: b.placeholder || "", value: v === undefined ? "" : v, autocomplete: b.type === "email" ? "email" : "off" });
          if (b.type === "number") input.setAttribute("inputmode", "decimal");
          input.addEventListener("input", function () { set(input.value); });
          return input;
        }
        case "long": {
          var ta = el("textarea", { class: "ff-input ff-textarea", id: name, rows: "4", placeholder: b.placeholder || "" });
          ta.value = v || "";
          ta.addEventListener("input", function () { set(ta.value); ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; });
          return ta;
        }
        case "dropdown": {
          var sel = el("select", { class: "ff-input ff-select", id: name }, [el("option", { value: "", text: "Select an option" })].concat(b.options.map(function (o) {
            var opt = el("option", { value: o.id, text: o.label });
            if (v === o.id) opt.selected = true;
            return opt;
          })));
          sel.addEventListener("change", function () { set(sel.value || undefined); });
          return sel;
        }
        case "choice": case "checkboxes": {
          var multi = b.type === "checkboxes";
          var group = el("div", { class: "ff-options", role: multi ? "group" : "radiogroup", "aria-labelledby": name + "-label" });
          var otherInput = null;
          var sync = function () {
            var picked = Array.prototype.filter.call(group.querySelectorAll("input[data-opt]"), function (i) { return i.checked; }).map(function (i) { return i.value; });
            var otherOn = otherInput && group.querySelector("input[data-other]").checked;
            var otherText = otherOn ? otherInput.value.trim() : "";
            if (multi) set(otherText ? picked.concat([{ other: otherText }]) : picked);
            else set(otherOn ? (otherText ? { other: otherText } : undefined) : picked[0]);
            group.querySelectorAll(".ff-option").forEach(function (row) { row.classList.toggle("on", row.querySelector("input").checked); });
          };
          b.options.forEach(function (o, i) {
            var checked = multi ? Array.isArray(v) && v.indexOf(o.id) > -1 : v === o.id;
            var input = el("input", { type: multi ? "checkbox" : "radio", name: name, value: o.id, "data-opt": "1" });
            input.checked = checked;
            input.addEventListener("change", sync);
            group.append(el("label", { class: "ff-option" + (checked ? " on" : "") }, [input, el("span", { class: "ff-key", text: String.fromCharCode(65 + i) }), el("span", { text: o.label })]));
          });
          if (b.other) {
            var oi = el("input", { type: multi ? "checkbox" : "radio", name: name, value: "__other", "data-other": "1" });
            otherInput = el("input", { class: "ff-other-text", type: "text", placeholder: "Other…", "aria-label": "Other" });
            otherInput.addEventListener("focus", function () { if (!oi.checked) { oi.checked = true; sync(); } });
            otherInput.addEventListener("input", sync);
            oi.addEventListener("change", sync);
            group.append(el("label", { class: "ff-option ff-other" }, [oi, el("span", { class: "ff-key", text: String.fromCharCode(65 + b.options.length) }), otherInput]));
          }
          return group;
        }
        case "rating": {
          var stars = el("div", { class: "ff-rating", role: "radiogroup", "aria-labelledby": name + "-label" });
          var paint = function (n) { stars.querySelectorAll("button").forEach(function (s, i) { s.classList.toggle("on", i < n); }); };
          for (var i = 1; i <= b.max; i++) {
            (function (n) {
              var s = el("button", { type: "button", class: "ff-star", role: "radio", "aria-checked": String(v === n), "aria-label": n + " of " + b.max, html: STAR });
              s.addEventListener("click", function () { set(n); paint(n); stars.querySelectorAll("button").forEach(function (x, k) { x.setAttribute("aria-checked", String(k + 1 === n)); }); });
              s.addEventListener("mouseenter", function () { paint(n); });
              stars.append(s);
            })(i);
          }
          stars.addEventListener("mouseleave", function () { paint(answers[b.id] || 0); });
          paint(v || 0);
          return stars;
        }
        case "scale": {
          var wrap = el("div", { class: "ff-scale-wrap" });
          var row = el("div", { class: "ff-scale", role: "radiogroup", "aria-labelledby": name + "-label" });
          for (var n = b.min; n <= b.max; n++) {
            (function (n) {
              var btn = el("button", { type: "button", role: "radio", "aria-checked": String(v === n), class: "ff-scale-btn" + (v === n ? " on" : ""), text: String(n) });
              btn.addEventListener("click", function () {
                set(n);
                row.querySelectorAll("button").forEach(function (x) { var on = x === btn; x.classList.toggle("on", on); x.setAttribute("aria-checked", String(on)); });
              });
              row.append(btn);
            })(n);
          }
          wrap.append(row);
          if (b.minLabel || b.maxLabel) wrap.append(el("div", { class: "ff-scale-labels" }, [el("span", { text: b.minLabel || "" }), el("span", { text: b.maxLabel || "" })]));
          return wrap;
        }
      }
      return null;
    }

    function blockEl(b) {
      if (b.type === "heading") return el("h2", { class: "ff-heading", text: b.text || "" });
      if (b.type === "text") return el("p", { class: "ff-text", text: b.text || "" });
      if (b.type === "divider") return el("hr", { class: "ff-divider" });
      if (!QUESTION[b.type]) return null;
      return el("div", { class: "ff-question", "data-q": b.id }, [
        el("label", { class: "ff-label", id: "q-" + b.id + "-label", for: "q-" + b.id }, [b.label || "Untitled question", b.required ? el("span", { class: "ff-req", "aria-label": "required", text: " *" }) : null]),
        b.help ? el("p", { class: "ff-help", text: b.help }) : null,
        fieldFor(b),
        el("p", { class: "ff-error", "data-error": b.id, role: "alert", text: errors[b.id] || "" }),
      ]);
    }

    function missing(list) {
      var found = {};
      list.forEach(function (b) {
        if (!QUESTION[b.type]) return;
        var v = answers[b.id];
        var empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
        if (b.required && empty) found[b.id] = "This question needs an answer.";
        else if (!empty && b.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim())) found[b.id] = "Enter a valid email address.";
      });
      return found;
    }

    function showErrors(found) {
      errors = found;
      var first = null;
      Object.keys(found).forEach(function (id) {
        var e = root.querySelector('[data-error="' + id + '"]');
        if (e) e.textContent = found[id];
        if (!first) first = root.querySelector('[data-q="' + id + '"]');
      });
      if (first) {
        first.scrollIntoView({ behavior: "smooth", block: "center" });
        var focusable = first.querySelector("input, textarea, select, button");
        if (focusable) focusable.focus({ preventScroll: true });
      }
    }

    function draw() {
      var last = page === pageList.length - 1;
      var submit = el("button", { type: "submit", class: "btn btn-primary ff-submit", text: last ? (form.settings.submitLabel || "Submit") : "Next" });
      var back = page > 0 ? el("button", { type: "button", class: "btn btn-ghost ff-back", text: "Back" }) : null;
      var formEl = el("form", { class: "ff-form", novalidate: true }, [
        page === 0 ? el("h1", { class: "ff-title", text: form.title }) : null,
        page === 0 && form.description ? el("p", { class: "ff-desc", text: form.description }) : null,
        pageList.length > 1 ? el("div", { class: "ff-progress", "aria-label": "Page " + (page + 1) + " of " + pageList.length }, [el("span", { style: "width:" + ((page + 1) / pageList.length) * 100 + "%" })]) : null,
      ].concat((pageList[page] || []).map(blockEl), [
        el("div", { class: "ff-actions" }, [back, submit, opts.preview ? el("span", { class: "muted small", text: "Preview: answers aren't saved" }) : null]),
      ]));
      if (back) back.addEventListener("click", function () { page--; draw(); root.scrollIntoView({ block: "start" }); });
      formEl.addEventListener("submit", async function (e) {
        e.preventDefault();
        var found = missing(pageList[page] || []);
        if (Object.keys(found).length) return showErrors(found);
        if (!last) { page++; draw(); root.scrollIntoView({ block: "start" }); return; }
        if (opts.preview) return done(form.settings.thankYou);
        submit.disabled = true;
        submit.textContent = "Sending…";
        try {
          var result = await opts.onSubmit(answers);
          done(result && result.thankYou ? result.thankYou : form.settings.thankYou);
        } catch (err) {
          submit.disabled = false;
          submit.textContent = form.settings.submitLabel || "Submit";
          if (err && err.errors) {
            // The server found problems: show them on whichever page holds the first one
            var target = pageList.findIndex(function (p) { return p.some(function (b) { return err.errors[b.id]; }); });
            if (target > -1 && target !== page) { page = target; draw(); }
            showErrors(err.errors);
          } else K.toast((err && err.message) || "Couldn't send your answers.");
        }
      });
      root.replaceChildren(formEl);
    }

    function done(message) {
      root.replaceChildren(el("div", { class: "ff-done" }, [
        el("span", { class: "ff-done-icon", html: K.icon("check") }),
        el("h1", { class: "ff-title", text: "Thank you" }),
        el("p", { class: "ff-desc", text: message }),
        opts.preview ? el("button", { type: "button", class: "btn btn-ghost", text: "Start again", onclick: function () { answers = {}; errors = {}; page = 0; draw(); } }) : el("a", { class: "btn btn-ghost", href: "/dashboard", text: "Back to Kowari" }),
      ]));
    }

    if (!pageList.length) root.replaceChildren(el("p", { class: "muted", text: "This form has no questions yet." }));
    else draw();
  }

  window.KowariForm = { render: render, pages: pages };
})();
