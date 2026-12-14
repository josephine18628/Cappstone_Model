// Form builder (admin), modelled on Tally: the form is a page you write on. Type "/" (or press +) to
// insert a question or layout block, click any text to edit it, drag the handle to reorder.
// Everything autosaves. Preview shows exactly what people will see; Results summarises the answers.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var view = document.getElementById("fb-view");
  var id = new URLSearchParams(location.search).get("id") || "";
  var state = { form: null, reach: 0, responses: 0, mode: "edit", saving: null, dirty: false };

  // ---------- block catalogue ----------
  var TYPES = [
    { type: "short", group: "Questions", label: "Short answer", keys: "text input single line" },
    { type: "long", group: "Questions", label: "Long answer", keys: "paragraph textarea comment feedback" },
    { type: "choice", group: "Questions", label: "Multiple choice", keys: "radio single select option" },
    { type: "checkboxes", group: "Questions", label: "Checkboxes", keys: "multi select many" },
    { type: "dropdown", group: "Questions", label: "Dropdown", keys: "select list" },
    { type: "rating", group: "Questions", label: "Rating", keys: "stars score" },
    { type: "scale", group: "Questions", label: "Linear scale", keys: "nps likert range opinion" },
    { type: "email", group: "Questions", label: "Email", keys: "address contact" },
    { type: "number", group: "Questions", label: "Number", keys: "numeric amount" },
    { type: "date", group: "Questions", label: "Date", keys: "day calendar" },
    { type: "heading", group: "Layout", label: "Heading", keys: "title section h2" },
    { type: "text", group: "Layout", label: "Text", keys: "paragraph description note" },
    { type: "divider", group: "Layout", label: "Divider", keys: "line separator hr" },
    { type: "page", group: "Layout", label: "Page break", keys: "new page step next" },
  ];
  var TYPE = {};
  TYPES.forEach(function (t) { TYPE[t.type] = t; });
  var GLYPH = {
    short: "Aa", long: "¶", choice: "◉", checkboxes: "☑", dropdown: "▾", rating: "★", scale: "1–5", email: "@", number: "#", date: "▦",
    heading: "H", text: "T", divider: "—", page: "⤓",
  };
  var QUESTION = { short: 1, long: 1, email: 1, number: 1, choice: 1, checkboxes: 1, dropdown: 1, rating: 1, scale: 1, date: 1 };
  var OPTIONS = { choice: 1, checkboxes: 1, dropdown: 1 };
  var uid = function () { return Math.random().toString(36).slice(2, 10); };

  function newBlock(type) {
    var b = { id: uid(), type: type };
    if (QUESTION[type]) { b.label = ""; b.help = ""; b.required = false; }
    if (OPTIONS[type]) b.options = [{ id: uid(), label: "Option 1" }];
    if (type === "rating") b.max = 5;
    if (type === "scale") { b.min = 1; b.max = 5; b.minLabel = ""; b.maxLabel = ""; }
    if (type === "heading" || type === "text") b.text = "";
    return b;
  }

  // ---------- saving ----------
  var saveTimer;
  var savedEl = document.querySelector("[data-saved]");
  function changed() {
    state.dirty = true;
    savedEl.textContent = "Unsaved changes";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }
  async function save() {
    if (!state.dirty) return;
    state.dirty = false;
    savedEl.textContent = "Saving…";
    var f = state.form;
    try {
      state.saving = K.api("/api/admin/forms/" + encodeURIComponent(id), { method: "PATCH", body: { title: f.title, description: f.description, blocks: f.blocks, settings: f.settings } });
      await state.saving;
      savedEl.textContent = state.dirty ? "Unsaved changes" : "Saved";
    } catch (err) {
      state.dirty = true;
      savedEl.textContent = "Couldn't save. Retrying…";
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 4000);
    }
  }
  window.addEventListener("beforeunload", function (e) { if (state.dirty) { save(); e.preventDefault(); } });

  // ---------- editable text ----------
  // Plain-text contenteditable that writes into obj[key]
  function editable(tag, cls, obj, key, placeholder, opts) {
    opts = opts || {};
    var node = el(tag, { class: "fb-editable " + cls, "data-placeholder": placeholder, spellcheck: "true" });
    try { node.contentEditable = "plaintext-only"; } catch (e) { node.contentEditable = "true"; }
    if (node.contentEditable !== "plaintext-only") node.contentEditable = "true";
    node.textContent = obj[key] || "";
    node.addEventListener("input", function () { obj[key] = node.textContent; changed(); });
    node.addEventListener("paste", function (e) {
      e.preventDefault();
      var text = (e.clipboardData || window.clipboardData).getData("text/plain");
      document.execCommand("insertText", false, opts.multiline ? text : text.replace(/\s*\n\s*/g, " "));
    });
    node.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !opts.multiline && !e.shiftKey) { e.preventDefault(); if (opts.onEnter) opts.onEnter(); }
    });
    return node;
  }

  function focusLater(selector) {
    requestAnimationFrame(function () {
      var node = view.querySelector(selector);
      if (!node) return;
      node.focus();
      // Caret at the end
      if (node.isContentEditable) {
        var range = document.createRange();
        range.selectNodeContents(node);
        range.collapse(false);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } else if (/^Option \d+$/.test(node.value || "")) node.select(); // a default label: typing replaces it
      else if (node.setSelectionRange && typeof node.value === "string") node.setSelectionRange(node.value.length, node.value.length);
    });
  }

  // ---------- insert menu ("/" and +) ----------
  var menu = null;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  document.addEventListener("pointerdown", function (e) { if (menu && !menu.contains(e.target)) closeMenu(); });

  // Opens next to `anchor`; `query` filters; `pick(type)` inserts
  function openInsertMenu(anchor, query, pick, opts) {
    closeMenu();
    opts = opts || {};
    var active = 0;
    var list = el("div", { class: "fb-menu-list", role: "listbox" });
    var search = opts.withSearch ? el("input", { class: "fb-menu-search", placeholder: "Search blocks", "aria-label": "Search blocks" }) : null;
    menu = el("div", { class: "fb-menu", role: "dialog", "aria-label": "Insert block" }, [search, list]);
    document.body.append(menu);
    var box = anchor.getBoundingClientRect();
    var top = box.bottom + 6;
    if (top + 380 > window.innerHeight) top = Math.max(8, box.top - 386);
    menu.style.top = top + "px";
    menu.style.left = Math.min(box.left, window.innerWidth - 300) + "px";

    function items(q) {
      q = (q || "").trim().toLowerCase();
      return TYPES.filter(function (t) { return !q || (t.label + " " + t.keys).toLowerCase().indexOf(q) > -1; });
    }
    function draw(q) {
      var found = items(q);
      if (active >= found.length) active = Math.max(0, found.length - 1);
      var nodes = [];
      var group = null;
      found.forEach(function (t, i) {
        if (t.group !== group) { group = t.group; nodes.push(el("div", { class: "fb-menu-group", text: group })); }
        var item = el("button", { type: "button", role: "option", class: "fb-menu-item" + (i === active ? " on" : ""), "aria-selected": String(i === active) }, [
          el("span", { class: "fb-glyph", text: GLYPH[t.type] }), el("span", { text: t.label }),
        ]);
        item.addEventListener("pointerdown", function (e) { e.preventDefault(); });
        item.addEventListener("click", function () { closeMenu(); pick(t.type); });
        item.addEventListener("mouseenter", function () { active = i; list.querySelectorAll(".fb-menu-item").forEach(function (n, k) { n.classList.toggle("on", k === i); }); });
        nodes.push(item);
      });
      if (!found.length) nodes.push(el("p", { class: "muted small fb-menu-empty", text: "No matching blocks" }));
      list.replaceChildren.apply(list, nodes);
      return found;
    }
    var current = draw(query);
    var api = {
      filter: function (q) { active = 0; current = draw(q); return current.length; },
      key: function (e) {
        if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(current.length - 1, active + 1); current = draw(opts.lastQuery ? opts.lastQuery() : search ? search.value : ""); scrollActive(); return true; }
        if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); current = draw(opts.lastQuery ? opts.lastQuery() : search ? search.value : ""); scrollActive(); return true; }
        if (e.key === "Enter") { e.preventDefault(); var t = current[active]; closeMenu(); if (t) pick(t.type); return true; }
        if (e.key === "Escape") { e.preventDefault(); closeMenu(); return true; }
        return false;
      },
    };
    function scrollActive() { var on = list.querySelector(".fb-menu-item.on"); if (on) on.scrollIntoView({ block: "nearest" }); }
    if (search) {
      search.addEventListener("input", function () { api.filter(search.value); });
      search.addEventListener("keydown", function (e) { api.key(e); });
      search.focus();
    }
    menu._api = api;
    return api;
  }

  function insertAt(index, type) {
    var b = newBlock(type);
    state.form.blocks.splice(index, 0, b);
    changed();
    drawBlocks();
    if (QUESTION[type]) focusLater('[data-block="' + b.id + '"] .fb-label');
    else if (type === "heading" || type === "text") focusLater('[data-block="' + b.id + '"] .fb-editable');
    else focusLater(".fb-add-input");
  }

  // ---------- block actions menu (the handle) ----------
  function openBlockMenu(anchor, b) {
    closeMenu();
    var blocks = state.form.blocks;
    var i = blocks.indexOf(b);
    var act = function (label, icon, fn, cls) {
      var btn = el("button", { type: "button", class: "fb-menu-item" + (cls ? " " + cls : "") }, [el("span", { class: "fb-glyph", html: K.icon(icon) }), el("span", { text: label })]);
      btn.addEventListener("click", function () { closeMenu(); fn(); });
      return btn;
    };
    var turnInto = QUESTION[b.type] ? TYPES.filter(function (t) { return QUESTION[t.type] && t.type !== b.type; }).map(function (t) {
      var btn = el("button", { type: "button", class: "fb-menu-item" }, [el("span", { class: "fb-glyph", text: GLYPH[t.type] }), el("span", { text: t.label })]);
      btn.addEventListener("click", function () { closeMenu(); changeType(b, t.type); });
      return btn;
    }) : [];
    menu = el("div", { class: "fb-menu", role: "menu" }, [
      el("div", { class: "fb-menu-list" }, [
        QUESTION[b.type] ? act(b.required ? "Make optional" : "Make required", "star", function () { b.required = !b.required; changed(); drawBlocks(); }) : null,
        act("Duplicate", "copy", function () { var copy = JSON.parse(JSON.stringify(b)); copy.id = uid(); (copy.options || []).forEach(function (o) { o.id = uid(); }); blocks.splice(i + 1, 0, copy); changed(); drawBlocks(); }),
        i > 0 ? act("Move up", "left", function () { blocks.splice(i, 1); blocks.splice(i - 1, 0, b); changed(); drawBlocks(); }, "rot-up") : null,
        i < blocks.length - 1 ? act("Move down", "left", function () { blocks.splice(i, 1); blocks.splice(i + 1, 0, b); changed(); drawBlocks(); }, "rot-down") : null,
        act("Delete", "trash", function () { blocks.splice(i, 1); changed(); drawBlocks(); }, "danger-text"),
        turnInto.length ? el("div", { class: "fb-menu-group", text: "Turn into" }) : null,
      ].concat(turnInto)),
    ]);
    document.body.append(menu);
    var box = anchor.getBoundingClientRect();
    var top = box.bottom + 4;
    if (top + 420 > window.innerHeight) top = Math.max(8, window.innerHeight - 430);
    menu.style.top = top + "px";
    menu.style.left = Math.max(8, box.left) + "px";
  }

  function changeType(b, type) {
    var keep = { id: b.id, label: b.label, help: b.help, required: b.required, options: b.options };
    var fresh = newBlock(type);
    Object.keys(b).forEach(function (k) { delete b[k]; });
    Object.assign(b, fresh, { id: keep.id, label: keep.label, help: keep.help, required: keep.required });
    if (OPTIONS[type] && keep.options) b.options = keep.options;
    changed();
    drawBlocks();
  }

  // ---------- drawing a block ----------
  function select(options, value, onChange, label) {
    var s = el("select", { class: "fb-mini-select", "aria-label": label }, options.map(function (o) {
      var opt = el("option", { value: String(o[0]), text: o[1] });
      if (String(o[0]) === String(value)) opt.selected = true;
      return opt;
    }));
    s.addEventListener("change", function () { onChange(s.value); });
    return s;
  }

  function optionsEditor(b) {
    var wrap = el("div", { class: "fb-options" });
    var marker = function (i) { return b.type === "checkboxes" ? el("span", { class: "fb-marker box" }) : b.type === "dropdown" ? el("span", { class: "fb-marker num", text: String(i + 1) }) : el("span", { class: "fb-marker" }); };
    b.options.forEach(function (o, i) {
      var input = el("input", { class: "fb-opt", value: o.label, placeholder: "Option " + (i + 1), "aria-label": "Option " + (i + 1), "data-opt": o.id });
      input.addEventListener("input", function () { o.label = input.value; changed(); });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          var fresh = { id: uid(), label: "" };
          b.options.splice(i + 1, 0, fresh);
          changed();
          drawBlocks();
          focusLater('[data-opt="' + fresh.id + '"]');
        } else if (e.key === "Backspace" && !input.value && b.options.length > 1) {
          e.preventDefault();
          b.options.splice(i, 1);
          changed();
          drawBlocks();
          var prev = b.options[Math.max(0, i - 1)];
          focusLater('[data-opt="' + prev.id + '"]');
        } else if (e.key === "ArrowDown" && b.options[i + 1]) { e.preventDefault(); focusLater('[data-opt="' + b.options[i + 1].id + '"]'); }
        else if (e.key === "ArrowUp" && b.options[i - 1]) { e.preventDefault(); focusLater('[data-opt="' + b.options[i - 1].id + '"]'); }
      });
      var remove = el("button", { type: "button", class: "fb-opt-x", "aria-label": "Remove option", title: "Remove option", html: K.icon("x") });
      remove.addEventListener("click", function () { if (b.options.length > 1) { b.options.splice(i, 1); changed(); drawBlocks(); } });
      wrap.append(el("div", { class: "fb-opt-row" }, [marker(i), input, remove]));
    });
    if (b.other) {
      var otherRemove = el("button", { type: "button", class: "fb-opt-x", "aria-label": "Remove Other", html: K.icon("x") });
      otherRemove.addEventListener("click", function () { b.other = false; changed(); drawBlocks(); });
      wrap.append(el("div", { class: "fb-opt-row fb-opt-other" }, [marker(b.options.length), el("span", { class: "muted", text: "Other (people type their own)" }), otherRemove]));
    }
    var add = el("button", { type: "button", class: "fb-link", text: "+ Add option" });
    add.addEventListener("click", function () { var fresh = { id: uid(), label: "" }; b.options.push(fresh); changed(); drawBlocks(); focusLater('[data-opt="' + fresh.id + '"]'); });
    var addOther = b.type !== "dropdown" && !b.other ? el("button", { type: "button", class: "fb-link", text: "+ Add “Other”" }) : null;
    if (addOther) addOther.addEventListener("click", function () { b.other = true; changed(); drawBlocks(); });
    wrap.append(el("div", { class: "fb-opt-actions" }, [add, addOther]));
    return wrap;
  }

  function fieldPreview(b) {
    switch (b.type) {
      case "short": case "email": case "number": case "long": {
        var ph = el(b.type === "long" ? "textarea" : "input", { class: "fb-ph" + (b.type === "long" ? " long" : ""), placeholder: b.type === "email" ? "name@example.com (placeholder)" : "Type placeholder text", "aria-label": "Placeholder text", rows: b.type === "long" ? "2" : null });
        ph.value = b.placeholder || "";
        ph.addEventListener("input", function () { b.placeholder = ph.value; changed(); });
        return ph;
      }
      case "date": return el("div", { class: "fb-ph fake", text: "dd / mm / yyyy" });
      case "choice": case "checkboxes": case "dropdown": return optionsEditor(b);
      case "rating": {
        var stars = el("div", { class: "fb-stars" });
        for (var i = 0; i < b.max; i++) stars.append(el("span", { html: K.icon("star") }));
        return el("div", { class: "fb-row" }, [stars, select([[3, "3 stars"], [4, "4 stars"], [5, "5 stars"], [6, "6 stars"], [7, "7 stars"], [10, "10 stars"]], b.max, function (v) { b.max = Number(v); changed(); drawBlocks(); }, "Number of stars")]);
      }
      case "scale": {
        var nums = el("div", { class: "fb-scale" });
        for (var n = b.min; n <= b.max; n++) nums.append(el("span", { text: String(n) }));
        var minLabel = el("input", { class: "fb-ph small", placeholder: "Label for " + b.min + " (optional)", value: b.minLabel || "" });
        var maxLabel = el("input", { class: "fb-ph small", placeholder: "Label for " + b.max + " (optional)", value: b.maxLabel || "" });
        minLabel.addEventListener("input", function () { b.minLabel = minLabel.value; changed(); });
        maxLabel.addEventListener("input", function () { b.maxLabel = maxLabel.value; changed(); });
        return el("div", {}, [
          nums,
          el("div", { class: "fb-row" }, [
            el("span", { class: "muted small", text: "From" }), select([[0, "0"], [1, "1"]], b.min, function (v) { b.min = Number(v); changed(); drawBlocks(); }, "Lowest value"),
            el("span", { class: "muted small", text: "to" }), select([[3, "3"], [4, "4"], [5, "5"], [6, "6"], [7, "7"], [10, "10"]], b.max, function (v) { b.max = Number(v); changed(); drawBlocks(); }, "Highest value"),
          ]),
          el("div", { class: "fb-row" }, [minLabel, maxLabel]),
        ]);
      }
    }
    return null;
  }

  function blockEl(b, index) {
    var body;
    if (QUESTION[b.type]) {
      var label = editable("div", "fb-label", b, "label", "Type a question", { onEnter: function () { focusLater('[data-block="' + b.id + '"] .fb-help'); } });
      var req = el("button", { type: "button", class: "fb-req" + (b.required ? " on" : ""), title: b.required ? "Required: click to make optional" : "Optional: click to make required", "aria-pressed": String(!!b.required), "aria-label": "Required", text: "*" });
      req.addEventListener("click", function () { b.required = !b.required; changed(); req.classList.toggle("on", b.required); req.setAttribute("aria-pressed", String(b.required)); req.title = b.required ? "Required: click to make optional" : "Optional: click to make required"; });
      body = el("div", { class: "fb-q" }, [
        el("div", { class: "fb-label-row" }, [label, req, el("span", { class: "fb-type-tag", text: TYPE[b.type].label })]),
        editable("div", "fb-help", b, "help", "Add a description (optional)"),
        fieldPreview(b),
      ]);
    } else if (b.type === "heading") body = editable("h2", "fb-heading", b, "text", "Heading");
    else if (b.type === "text") body = editable("p", "fb-text", b, "text", "Write some text", { multiline: true });
    else if (b.type === "divider") body = el("hr", { class: "fb-hr" });
    else body = el("div", { class: "fb-pagebreak" }, [el("span", { text: "Page break" })]);

    var plus = el("button", { type: "button", class: "fb-gutter-btn", "aria-label": "Insert a block below", title: "Insert below", html: K.icon("plus") });
    plus.addEventListener("click", function () { openInsertMenu(plus, "", function (type) { insertAt(index + 1, type); }, { withSearch: true }); });
    // A span, not a button: Firefox won't start a drag from a button
    var handle = el("span", { role: "button", tabindex: "0", class: "fb-gutter-btn fb-handle", draggable: "true", "aria-label": "Drag to move, or press Enter for options", title: "Drag to move · click for options", html: K.icon("grip") });
    handle.addEventListener("click", function () { openBlockMenu(handle, b); });
    handle.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openBlockMenu(handle, b); } });

    var node = el("div", { class: "fb-block fbt-" + b.type, "data-block": b.id }, [el("div", { class: "fb-gutter" }, [plus, handle]), el("div", { class: "fb-body" }, [body])]);

    // Drag to reorder: a line shows where it will land
    handle.addEventListener("dragstart", function (e) {
      state.dragging = b.id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", b.id);
      e.dataTransfer.setDragImage(node, 20, 20);
      requestAnimationFrame(function () { node.classList.add("dragging"); });
    });
    handle.addEventListener("dragend", function () { state.dragging = null; node.classList.remove("dragging"); view.querySelectorAll(".drop-before, .drop-after").forEach(function (n) { n.classList.remove("drop-before", "drop-after"); }); });
    node.addEventListener("dragover", function (e) {
      if (!state.dragging || state.dragging === b.id) return;
      e.preventDefault();
      var box = node.getBoundingClientRect();
      var after = e.clientY > box.top + box.height / 2;
      node.classList.toggle("drop-after", after);
      node.classList.toggle("drop-before", !after);
    });
    node.addEventListener("dragleave", function () { node.classList.remove("drop-before", "drop-after"); });
    node.addEventListener("drop", function (e) {
      e.preventDefault();
      var blocks = state.form.blocks;
      var from = blocks.findIndex(function (x) { return x.id === state.dragging; });
      if (from < 0) return;
      var after = node.classList.contains("drop-after");
      var moved = blocks.splice(from, 1)[0];
      var to = blocks.indexOf(b) + (after ? 1 : 0);
      blocks.splice(to, 0, moved);
      state.dragging = null;
      changed();
      drawBlocks();
    });
    return node;
  }

  // ---------- the editor page ----------
  var blocksEl;
  function drawBlocks() {
    if (!blocksEl) return;
    blocksEl.replaceChildren.apply(blocksEl, state.form.blocks.map(blockEl));
  }

  function drawEdit() {
    var f = state.form;
    var title = editable("h1", "fb-title", f, "title", "Form title", { onEnter: function () { focusLater(".fb-desc"); } });
    title.addEventListener("input", function () { document.title = (f.title || "Untitled form") + " | Form builder | Kowari"; });
    var desc = editable("div", "fb-desc", f, "description", "Add a description (optional). Tell people why you're asking.", { multiline: true });
    blocksEl = el("div", { class: "fb-blocks" });
    drawBlocks();

    // The "type / to insert" line at the end, like Tally's empty line
    var addInput = el("input", { class: "fb-add-input", placeholder: "Type ‘/’ to insert a block, or write text and press Enter", "aria-label": "Insert a block" });
    var addPlus = el("button", { type: "button", class: "fb-gutter-btn visible", "aria-label": "Insert a block", title: "Insert a block", html: K.icon("plus") });
    var menuApi = null;
    var queryOf = function () { var v = addInput.value; var at = v.lastIndexOf("/"); return at > -1 ? v.slice(at + 1) : ""; };
    var pickFromLine = function (type) {
      var v = addInput.value;
      var at = v.lastIndexOf("/");
      var before = (at > -1 ? v.slice(0, at) : v).trim();
      addInput.value = "";
      menuApi = null;
      var b = newBlock(type);
      if (before && QUESTION[type]) b.label = before;
      if (before && (type === "heading" || type === "text")) b.text = before;
      state.form.blocks.push(b);
      changed();
      drawBlocks();
      if (QUESTION[type]) focusLater('[data-block="' + b.id + '"] ' + (b.label ? (OPTIONS[type] ? ".fb-opt" : ".fb-help") : ".fb-label"));
      else focusLater(".fb-add-input");
    };
    addInput.addEventListener("input", function () {
      var v = addInput.value;
      if (v.indexOf("/") > -1) {
        if (!menu || !menuApi) menuApi = openInsertMenu(addInput, queryOf(), pickFromLine, { lastQuery: queryOf });
        else if (!menuApi.filter(queryOf()) && queryOf().length > 12) { closeMenu(); menuApi = null; }
      } else if (menu) { closeMenu(); menuApi = null; }
    });
    addInput.addEventListener("keydown", function (e) {
      if (menu && menuApi && menuApi.key(e)) { if (e.key === "Escape") menuApi = null; return; }
      if (e.key === "Enter" && addInput.value.trim()) {
        e.preventDefault();
        var b = newBlock("text");
        b.text = addInput.value.trim();
        addInput.value = "";
        state.form.blocks.push(b);
        changed();
        drawBlocks();
      }
      if (e.key === "Backspace" && !addInput.value && state.form.blocks.length) {
        var last = state.form.blocks[state.form.blocks.length - 1];
        e.preventDefault();
        focusLater('[data-block="' + last.id + '"] .fb-editable, [data-block="' + last.id + '"] .fb-opt');
      }
    });
    addPlus.addEventListener("click", function () { openInsertMenu(addPlus, "", function (type) { insertAt(state.form.blocks.length, type); }, { withSearch: true }); });

    // The button people press, and what they see afterwards
    var submitLabel = el("input", { class: "fb-submit-label", value: f.settings.submitLabel, "aria-label": "Submit button text", size: String(Math.max(6, f.settings.submitLabel.length + 1)) });
    submitLabel.addEventListener("input", function () { f.settings.submitLabel = submitLabel.value || "Submit"; submitLabel.size = Math.max(6, submitLabel.value.length + 1); changed(); });
    var thanks = el("textarea", { class: "fb-thanks", rows: "2", "aria-label": "Thank-you message" });
    thanks.value = f.settings.thankYou;
    thanks.addEventListener("input", function () { f.settings.thankYou = thanks.value; changed(); });

    view.replaceChildren(el("div", { class: "fb-doc" }, [
      title, desc, blocksEl,
      el("div", { class: "fb-block fb-add" }, [el("div", { class: "fb-gutter" }, [addPlus]), el("div", { class: "fb-body" }, [addInput])]),
      el("div", { class: "fb-end" }, [
        el("span", { class: "fb-submit-btn" }, [submitLabel, el("span", { html: K.icon("arrow") })]),
        el("label", { class: "fb-thanks-wrap" }, [el("span", { class: "muted small", text: "After they submit, show:" }), thanks]),
      ]),
    ]));
    if (!f.blocks.length) focusLater(".fb-add-input");
  }

  // ---------- preview ----------
  function drawPreview() {
    var root = el("div", { class: "ff-root ff-preview" });
    view.replaceChildren(el("p", { class: "muted small fb-preview-note", text: "This is exactly what people will see. Answers here aren't saved." }), root);
    window.KowariForm.render(root, { id: id, title: state.form.title, description: state.form.description, blocks: state.form.blocks, settings: state.form.settings }, { preview: true });
  }

  // ---------- results ----------
  function pct(n, total) { return total ? Math.round((n / total) * 100) : 0; }
  async function drawResults() {
    view.replaceChildren(el("p", { class: "muted loading-line", text: "Loading results…" }));
    var data = await K.api("/api/admin/forms/" + encodeURIComponent(id) + "/responses");
    var total = data.responses.length;
    var tabs = el("div", { class: "idea-tabs", role: "tablist" });
    var body = el("div", { class: "fb-results-body" });
    var sub = "summary";
    function tab(key, label) {
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(sub === key), text: label });
      b.addEventListener("click", function () { sub = key; tabs.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); }); draw(); });
      return b;
    }
    tabs.append(tab("summary", "Summary"), tab("responses", "Responses (" + total + ")"));
    function draw() {
      if (!total) { body.replaceChildren(el("div", { class: "empty-state" }, [el("p", { class: "muted", text: state.form.status === "live" ? "No responses yet. They'll appear here as people answer." : "No responses yet. Publish the form to start collecting answers." })])); return; }
      if (sub === "summary") {
        body.replaceChildren.apply(body, data.summary.map(function (q) {
          var card = el("section", { class: "card fb-sum" }, [el("div", { class: "fb-sum-head" }, [el("h3", { text: q.label || "Untitled question" }), el("span", { class: "muted small", text: q.answered + " of " + total + " answered" })])]);
          if (q.options) {
            var max = Math.max.apply(null, q.options.map(function (o) { return o.count; }).concat([1]));
            card.append(el("div", { class: "hbars" }, q.options.map(function (o) {
              return el("div", { class: "hbar", title: o.label + ": " + o.count }, [
                el("span", { class: "hbar-label", text: o.label }),
                el("span", { class: "hbar-track" }, [el("span", { class: "hbar-fill", style: "width:" + Math.max(1.5, (o.count / max) * 100) + "%" })]),
                el("span", { class: "hbar-value", text: o.count + " · " + pct(o.count, q.answered) + "%" }),
              ]);
            })));
            if (q.others && q.others.length) card.append(el("details", { class: "data-table" }, [el("summary", { text: "“Other” answers" }), el("ul", { class: "fb-texts" }, q.others.map(function (t) { return el("li", { text: t }); }))]));
          } else if (q.distribution) {
            var dmax = Math.max.apply(null, q.distribution.map(function (d) { return d.count; }).concat([1]));
            card.append.apply(card, [
              el("p", { class: "fb-avg" }, [el("b", { text: q.average === null ? "–" : q.average.toFixed(1) }), el("span", { class: "muted", text: " average" + (q.type === "rating" ? " out of " + q.max : " on " + q.min + "–" + q.max) })]),
              el("div", { class: "fb-dist" }, q.distribution.map(function (d) {
                return el("div", { class: "fb-dist-col", title: d.value + ": " + d.count }, [
                  el("span", { class: "fb-dist-n", text: d.count ? String(d.count) : "" }),
                  el("span", { class: "fb-dist-bar", style: "height:" + Math.max(3, (d.count / dmax) * 90) + "px" }),
                  el("span", { class: "fb-dist-v", text: String(d.value) }),
                ]);
              })),
              q.minLabel || q.maxLabel ? el("div", { class: "ff-scale-labels" }, [el("span", { text: q.minLabel }), el("span", { text: q.maxLabel })]) : null,
            ].filter(Boolean)); // append(null) would print "null"
          } else if (q.type === "number") {
            card.append(el("p", { class: "fb-avg" }, [el("b", { text: q.average === null ? "–" : String(Math.round(q.average * 100) / 100) }), el("span", { class: "muted", text: " average · lowest " + q.min + " · highest " + q.max })]));
          } else {
            card.append(q.recent.length ? el("ul", { class: "fb-texts" }, q.recent.map(function (t) { return el("li", { text: t }); })) : el("p", { class: "muted small", text: "No answers yet." }));
          }
          return card;
        }));
      } else {
        var questions = state.form.blocks.filter(function (b) { return QUESTION[b.type]; });
        var text = function (b, v) {
          if (v === undefined || v === null) return "";
          var label = function (oid) { return ((b.options || []).filter(function (o) { return o.id === oid; })[0] || {}).label || ""; };
          if (b.type === "choice" || b.type === "dropdown") return typeof v === "object" ? "Other: " + v.other : label(v);
          if (b.type === "checkboxes") return v.map(function (x) { return typeof x === "object" ? "Other: " + x.other : label(x); }).join(", ");
          if (b.type === "rating") return v + " / " + b.max;
          return String(v);
        };
        body.replaceChildren(el("div", { class: "admin-table fb-resp-table" }, [el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Person", "School", "Submitted"].concat(questions.map(function (q) { return q.label || "Untitled"; })).map(function (h) { return el("th", { text: h }); }))]),
          el("tbody", {}, data.responses.map(function (r) {
            return el("tr", {}, [
              el("td", {}, [el("div", { class: "who-cell" }, [el("div", {}, [el("b", { text: r.name }), el("span", { class: "muted small", text: r.email })])])]),
              el("td", { text: r.school || "" }),
              el("td", { text: new Date(r.createdAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }),
            ].concat(questions.map(function (q) { return el("td", { class: "fb-cell", text: text(q, r.answers[q.id]) }); })));
          })),
        ])]));
      }
    }
    draw();
    view.replaceChildren(el("div", { class: "fb-results" }, [
      el("section", { class: "kpis admin-kpis" }, [
        kpi("Responses", String(total)),
        kpi("Reach", String(data.reach), audienceText(state.form.audience)),
        kpi("Response rate", data.reach ? pct(total, data.reach) + "%" : "–"),
        kpi("Status", state.form.status.charAt(0).toUpperCase() + state.form.status.slice(1)),
      ]),
      el("div", { class: "fb-results-bar" }, [tabs, el("span", { class: "spacer" }), total ? el("a", { class: "btn btn-ghost btn-sm", href: "/api/admin/forms/" + encodeURIComponent(id) + "/responses?format=csv", html: K.icon("download") + "Download CSV" }) : null]),
      body,
    ]));
  }
  function kpi(label, value, note) {
    return el("div", { class: "kpi" }, [el("div", { class: "kpi-head", text: label }), el("div", { class: "kpi-body" }, [el("div", { class: "kpi-value", text: value }), note ? el("div", { class: "kpi-note", text: note }) : null])]);
  }
  function audienceText(a) {
    var roles = a.roles && a.roles.length ? " (" + a.roles.join(", ") + ")" : "";
    return (a.type === "schools" ? a.schoolIds.length + " school" + (a.schoolIds.length === 1 ? "" : "s") : "Everyone") + roles;
  }

  // ---------- publish ----------
  async function openPublish() {
    await save();
    var f = state.form;
    var audience = JSON.parse(JSON.stringify(f.audience));
    var overlay = el("div", { class: "modal-backdrop" });
    var panel = el("div", { class: "modal fb-publish", role: "dialog", "aria-modal": "true", "aria-label": "Publish form" }, [el("p", { class: "muted", text: "Loading…" })]);
    overlay.append(panel);
    function close() { overlay.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.addEventListener("keydown", onKey);
    document.body.append(overlay);
    var info = await K.api("/api/admin/forms/audience");
    var link = location.origin + "/form?id=" + encodeURIComponent(id);
    var reachEl = el("b", { text: "…" });
    var emailBox = el("input", { type: "checkbox" });
    var refreshTimer;
    function refreshReach() {
      clearTimeout(refreshTimer);
      if (audience.type === "schools" && !audience.schoolIds.length) { reachEl.textContent = "nobody yet: choose at least one school"; return; }
      refreshTimer = setTimeout(async function () {
        var q = "?type=" + audience.type + "&schools=" + audience.schoolIds.join(",") + "&roles=" + audience.roles.join(",");
        var r = await K.api("/api/admin/forms/audience" + q);
        reachEl.textContent = r.reach + (r.reach === 1 ? " person" : " people");
      }, 150);
    }

    var schoolList = el("div", { class: "fb-school-list" });
    var schoolSearch = el("input", { type: "search", placeholder: "Search schools", "aria-label": "Search schools" });
    function drawSchools() {
      var q = schoolSearch.value.trim().toLowerCase();
      schoolList.replaceChildren.apply(schoolList, info.schools.filter(function (s) { return !q || s.name.toLowerCase().indexOf(q) > -1; }).slice(0, 100).map(function (s) {
        var box = el("input", { type: "checkbox" });
        box.checked = audience.schoolIds.indexOf(s.id) > -1;
        box.addEventListener("change", function () {
          if (box.checked) audience.schoolIds.push(s.id);
          else audience.schoolIds = audience.schoolIds.filter(function (x) { return x !== s.id; });
          refreshReach();
        });
        return el("label", { class: "fb-school" }, [box, el("span", { text: s.name }), el("span", { class: "muted small", text: s.users + " " + (s.users === 1 ? "person" : "people") })]);
      }));
      if (!info.schools.length) schoolList.append(el("p", { class: "muted small", text: "Nobody has chosen a school yet." }));
    }
    schoolSearch.addEventListener("input", drawSchools);
    var schoolsWrap = el("div", { class: "fb-schools", hidden: audience.type !== "schools" }, [el("label", { class: "input" }, [schoolSearch]), schoolList]);
    var radios = [["all", "Everyone on Kowari"], ["schools", "People at specific schools"]].map(function (o) {
      var r = el("input", { type: "radio", name: "aud", value: o[0] });
      r.checked = audience.type === o[0];
      r.addEventListener("change", function () { audience.type = o[0]; schoolsWrap.hidden = o[0] !== "schools"; refreshReach(); });
      return el("label", { class: "fb-radio" }, [r, el("span", { text: o[1] })]);
    });
    var roleChips = el("div", { class: "fb-chips" }, info.roles.map(function (role) {
      var on = audience.roles.indexOf(role) > -1;
      var chip = el("button", { type: "button", class: "track-chip" + (on ? " on" : ""), "aria-pressed": String(on), text: role.charAt(0).toUpperCase() + role.slice(1) });
      chip.addEventListener("click", function () {
        var i = audience.roles.indexOf(role);
        if (i > -1) audience.roles.splice(i, 1); else audience.roles.push(role);
        chip.classList.toggle("on", i === -1);
        chip.setAttribute("aria-pressed", String(i === -1));
        refreshReach();
      });
      return chip;
    }));

    var primary = el("button", { type: "button", class: "btn btn-primary", text: f.status === "live" ? "Update who it's for" : "Publish" });
    primary.addEventListener("click", async function () {
      if (audience.type === "schools" && !audience.schoolIds.length) return K.toast("Choose at least one school, or send it to everyone.");
      primary.disabled = true;
      try {
        var res = await K.api("/api/admin/forms/" + encodeURIComponent(id) + "/publish", { method: "POST", body: { status: "live", audience: audience, email: emailBox.checked } });
        f.status = "live";
        f.audience = audience;
        setStatus();
        close();
        K.toast(res.emailing ? "Published · emailing " + res.emailing + " people" : "Published");
      } catch (err) { K.toast(err.message); primary.disabled = false; }
    });
    var secondary = null;
    if (f.status === "live") {
      secondary = el("button", { type: "button", class: "btn btn-ghost danger-text", text: "Close form" });
      secondary.addEventListener("click", async function () {
        await K.api("/api/admin/forms/" + encodeURIComponent(id) + "/publish", { method: "POST", body: { status: "closed" } });
        f.status = "closed"; setStatus(); close(); K.toast("Form closed: it no longer accepts answers");
      });
    }
    var copy = el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("copy") + "Copy link" });
    copy.addEventListener("click", function () { navigator.clipboard.writeText(link).then(function () { K.toast("Link copied"); }); });

    panel.replaceChildren(
      el("div", { class: "modal-head" }, [el("div", {}, [el("h2", { text: f.status === "live" ? "Your form is live" : "Publish “" + f.title + "”" }), el("p", { class: "muted", text: "It appears on their dashboard until they answer it or choose “Not now”." })]), el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
      el("div", { class: "fb-pub-body" }, [
        el("p", { class: "field-label", text: "Who is it for?" }),
        el("div", { class: "fb-radios" }, radios),
        schoolsWrap,
        el("p", { class: "field-label", text: "Only some roles? (optional)" }),
        roleChips,
        el("p", { class: "fb-reach" }, ["Reaches ", reachEl, " right now. People who join later and match will see it too."]),
        el("label", { class: "fb-check" }, [emailBox, el("span", { text: f.emailedAt ? "Email people who haven't answered yet (sent before on " + new Date(f.emailedAt).toLocaleDateString() + ")" : "Also email them a link" })]),
        f.status === "live" ? el("div", { class: "fb-link-row" }, [el("code", { text: link }), copy]) : null,
      ]),
      el("div", { class: "card-actions" }, [secondary, el("span", { class: "spacer" }), primary]),
    );
    drawSchools();
    refreshReach();
  }

  // ---------- top bar ----------
  var statusEl = document.querySelector("[data-status]");
  var publishBtn = document.querySelector("[data-publish]");
  function setStatus() {
    var s = state.form.status;
    statusEl.textContent = s === "live" ? "Live" : s === "closed" ? "Closed" : "Draft";
    statusEl.className = "pill " + (s === "live" ? "ok" : s === "closed" ? "warn" : "muted");
    publishBtn.textContent = s === "live" ? "Share" : s === "closed" ? "Reopen" : "Publish";
  }
  publishBtn.addEventListener("click", function () {
    if (state.form.status === "closed") {
      K.api("/api/admin/forms/" + encodeURIComponent(id) + "/publish", { method: "POST", body: { status: "live" } }).then(function () { state.form.status = "live"; setStatus(); K.toast("Form reopened"); }).catch(function (e) { K.toast(e.message); });
      return;
    }
    openPublish();
  });
  document.querySelectorAll("[data-mode]").forEach(function (b) {
    b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); });
  });
  function setMode(mode) {
    closeMenu();
    state.mode = mode;
    document.querySelectorAll("[data-mode]").forEach(function (b) { var on = b.getAttribute("data-mode") === mode; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    try { history.replaceState(null, "", "?id=" + encodeURIComponent(id) + (mode === "edit" ? "" : "#" + mode)); } catch (e) {}
    if (mode === "edit") drawEdit();
    else if (mode === "preview") drawPreview();
    else save().then(drawResults).catch(function (e) { view.replaceChildren(el("p", { class: "muted", text: e.message })); });
  }

  K.user.then(async function (user) {
    if (!user) return;
    try {
      var data = await K.api("/api/admin/forms/" + encodeURIComponent(id));
      state.form = data.form;
      state.reach = data.reach;
      state.responses = data.responses;
      document.title = data.form.title + " | Form builder | Kowari";
      setStatus();
      savedEl.textContent = "";
      var hash = location.hash.slice(1);
      setMode(hash === "preview" || hash === "results" ? hash : "edit");
    } catch (err) {
      view.replaceChildren(el("p", { class: "muted", text: err.message }));
    }
  });
})();
