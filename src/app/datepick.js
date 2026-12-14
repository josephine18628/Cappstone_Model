// Date popovers modelled on Loopo's reschedule and date-range popovers.
//   KowariDatePick.single(anchor, { value, title, note, onPick(dateOrNull) })
//   KowariDatePick.range(anchor, { start, end, onApply(start, end) })
// Keyboard: arrows move the day, Enter picks, Escape closes. Dates are YYYY-MM-DD strings (local).
(function () {
  var K = window.Kowari;
  var el = K.el;
  var DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var iso = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  var parse = function (s) { var p = s.split("-"); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); };
  var add = function (s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  var today = function () { return iso(new Date()); };
  var nice = function (s) { return parse(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }); };
  var monday = function (s) { var d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };

  var open = null;
  function close() {
    if (!open) return;
    open.el.remove();
    document.removeEventListener("pointerdown", open.outside, true);
    document.removeEventListener("keydown", open.keys, true);
    var back = open.anchor;
    open = null;
    if (back && back.focus) back.focus();
  }

  function place(pop, anchor) {
    document.body.append(pop);
    var a = anchor.getBoundingClientRect();
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var top = a.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 6);
    var left = Math.min(Math.max(8, a.left), window.innerWidth - w - 8);
    pop.style.top = top + "px";
    pop.style.left = left + "px";
  }

  function mount(anchor, pop, onKeys) {
    close();
    var outside = function (e) { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    var keys = function (e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } else if (onKeys) onKeys(e); };
    open = { el: pop, anchor: anchor, outside: outside, keys: keys };
    place(pop, anchor);
    setTimeout(function () {
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", keys, true);
    });
  }

  // One month grid. `cls(day)` returns extra classes; `pick(day)` handles a click.
  function month(first, cls, pick, label) {
    var start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    var cells = [];
    for (var i = 0; i < 42; i++) {
      var d = new Date(start);
      d.setDate(start.getDate() + i);
      if (i >= 35 && d.getMonth() !== first.getMonth()) break;
      var day = iso(d);
      var other = d.getMonth() !== first.getMonth();
      var b = el("button", { type: "button", class: "dp-day" + (other ? " other" : "") + (day === today() ? " today" : "") + " " + (cls(day) || ""), "data-day": day, tabindex: "-1", "aria-label": nice(day), text: String(d.getDate()) });
      (function (day) { b.addEventListener("click", function () { pick(day); }); })(day);
      cells.push(b);
    }
    return el("div", { class: "dp-month" }, [
      label ? el("p", { class: "dp-month-name", text: first.toLocaleDateString(undefined, { month: "long", year: "numeric" }) }) : null,
      el("div", { class: "dp-grid", role: "grid" }, DOW.map(function (d) { return el("span", { class: "dp-dow", text: d }); }).concat(cells)),
    ]);
  }

  // ---------- reschedule (one date) ----------
  function single(anchor, opts) {
    var chosen = opts.value || null;
    var focus = chosen || today();
    var shown = parse(focus); shown.setDate(1);
    var pop = el("div", { class: "dp-pop dp-single", role: "dialog", "aria-label": opts.title || "Choose a date" });
    var quick = [["Today", today()], ["Tomorrow", add(today(), 1)], ["Next week", add(monday(today()), 7)], ["In 2 weeks", add(today(), 14)]];
    function draw() {
      var head = el("div", { class: "dp-head" }, [
        el("button", { type: "button", class: "dp-nav", "aria-label": "Previous month", html: K.icon("left"), onclick: function () { shown.setMonth(shown.getMonth() - 1); draw(); } }),
        el("p", { class: "dp-title", text: shown.toLocaleDateString(undefined, { month: "long", year: "numeric" }) }),
        el("button", { type: "button", class: "dp-nav flip", "aria-label": "Next month", html: K.icon("left"), onclick: function () { shown.setMonth(shown.getMonth() + 1); draw(); } }),
      ]);
      var grid = month(new Date(shown), function (day) { return (day === chosen ? "on" : "") + (day === focus ? " focus" : ""); }, function (day) { chosen = day; focus = day; draw(); });
      var chips = el("div", { class: "dp-quick" }, quick.map(function (q) {
        var b = el("button", { type: "button", class: "dp-chip" + (chosen === q[1] ? " on" : ""), text: q[0] });
        b.addEventListener("click", function () { chosen = q[1]; focus = q[1]; shown = parse(q[1]); shown.setDate(1); draw(); });
        return b;
      }));
      var apply = el("button", { type: "button", class: "btn btn-primary btn-sm", text: opts.applyLabel || "Reschedule", disabled: !chosen });
      apply.addEventListener("click", function () { close(); opts.onPick(chosen); });
      var clear = opts.value ? el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "No date", onclick: function () { close(); opts.onPick(null); } }) : null;
      pop.replaceChildren.apply(pop, [
        opts.title ? el("p", { class: "dp-label", text: opts.title }) : null,
        chips, head, grid,
        el("p", { class: "dp-note" }, [K.el("span", { html: K.icon("cal") }), chosen ? nice(chosen) + (opts.note ? " · " + opts.note : "") : "Pick a day"]),
        el("div", { class: "dp-foot" }, [clear, el("span", { class: "spacer" }), el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel", onclick: close }), apply]),
      ].filter(Boolean));
      var f = pop.querySelector('[data-day="' + focus + '"]');
      if (f) { f.tabIndex = 0; if (pop.contains(document.activeElement) || !document.activeElement || document.activeElement === document.body || document.activeElement === anchor) f.focus({ preventScroll: true }); }
    }
    mount(anchor, pop, function (e) {
      var step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (step && pop.contains(document.activeElement) && document.activeElement.classList.contains("dp-day")) {
        e.preventDefault();
        focus = add(focus, step);
        var f = parse(focus);
        if (f.getMonth() !== shown.getMonth() || f.getFullYear() !== shown.getFullYear()) { shown = new Date(f); shown.setDate(1); }
        draw();
      } else if (e.key === "Enter" && document.activeElement && document.activeElement.classList.contains("dp-day")) {
        e.preventDefault();
        chosen = document.activeElement.getAttribute("data-day");
        close();
        opts.onPick(chosen);
      }
    });
    draw();
    place(pop, anchor);
  }

  // ---------- date range (presets + two months) ----------
  function range(anchor, opts) {
    var start = opts.start || null;
    var end = opts.end || null;
    var hover = null;
    var shown = parse(start || today()); shown.setDate(1);
    var t = today();
    var presets = [
      ["This week", monday(t), add(monday(t), 6)],
      ["Next week", add(monday(t), 7), add(monday(t), 13)],
      ["Next 2 weeks", t, add(t, 13)],
      ["Next 30 days", t, add(t, 29)],
      ["Rest of the month", t, iso(new Date(parse(t).getFullYear(), parse(t).getMonth() + 1, 0))],
      ["Custom", null, null],
    ];
    var pop = el("div", { class: "dp-pop dp-range", role: "dialog", "aria-label": opts.title || "Choose dates" });
    function pick(day) {
      if (!start || (start && end) || day < start) { start = day; end = null; }
      else end = day;
      draw();
    }
    function draw() {
      var lo = start, hi = end || (start && hover && hover > start ? hover : null);
      var cls = function (day) {
        var c = [];
        if (day === start) c.push("on", "edge-start");
        if (day === end) c.push("on", "edge-end");
        if (lo && hi && day > lo && day < hi) c.push("in-range");
        return c.join(" ");
      };
      var second = new Date(shown); second.setMonth(second.getMonth() + 1);
      var active = presets.filter(function (p) { return p[1] === start && p[2] === end; })[0];
      var apply = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Apply", disabled: !(start && end) });
      apply.addEventListener("click", function () { close(); opts.onApply(start, end); });
      var months = el("div", { class: "dp-months" }, [month(new Date(shown), cls, pick, true), month(second, cls, pick, true)]);
      months.addEventListener("mouseover", function (e) { var d = e.target.getAttribute && e.target.getAttribute("data-day"); if (d && start && !end && d !== hover) { hover = d; draw(); } });
      pop.replaceChildren(
        el("div", { class: "dp-presets" }, [el("p", { class: "dp-label", text: "Presets" })].concat(presets.map(function (p) {
          var b = el("button", { type: "button", class: "dp-preset" + ((active === p) || (!active && p[0] === "Custom" && start) ? " on" : ""), text: p[0] });
          b.addEventListener("click", function () { if (p[1]) { start = p[1]; end = p[2]; shown = parse(start); shown.setDate(1); } draw(); });
          return b;
        }))),
        el("div", { class: "dp-main" }, [
          el("div", { class: "dp-fields" }, [
            el("div", { class: "dp-field" + (!start || end ? "" : " active") }, [el("span", { class: "dp-label", text: "Start" }), el("b", { text: start ? nice(start) : "–" })]),
            el("div", { class: "dp-field" + (start && !end ? " active" : "") }, [el("span", { class: "dp-label", text: "Due" }), el("b", { text: end ? nice(end) + (end === t ? " · today" : "") : "–" })]),
          ]),
          el("div", { class: "dp-head" }, [
            el("button", { type: "button", class: "dp-nav", "aria-label": "Previous month", html: K.icon("left"), onclick: function () { shown.setMonth(shown.getMonth() - 1); draw(); } }),
            el("span", { class: "spacer" }),
            el("button", { type: "button", class: "dp-nav flip", "aria-label": "Next month", html: K.icon("left"), onclick: function () { shown.setMonth(shown.getMonth() + 1); draw(); } }),
          ]),
          months,
          el("div", { class: "dp-foot" }, [
            el("span", { class: "muted small", text: start && end ? Math.round((parse(end) - parse(start)) / 86400000) + 1 + " days" : start ? "Now pick the due date" : "Pick the start date" }),
            el("span", { class: "spacer" }),
            opts.start || opts.end ? el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Clear dates", onclick: function () { close(); opts.onApply(null, null); } }) : null,
            el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel", onclick: close }),
            apply,
          ]),
        ]),
      );
    }
    mount(anchor, pop);
    draw();
    place(pop, anchor);
  }

  window.KowariDatePick = { single: single, range: range, close: close };
})();
