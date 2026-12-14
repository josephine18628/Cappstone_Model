// The project Notes tab: typed notes, whiteboards and sticky-note boards, shared live with everyone on
// the project. The editors themselves are in the editor bundle (editor/notes.js), loaded on first use.
//   window.KowariNotes.view(ctx) -> the tab;  .leave() closes the open note's connection
(function () {
  var K = window.Kowari;
  var el = K.el;
  var BUNDLE = "/app/editor/notes.js?v=2bd042e8so9";
  var KINDS = {
    text: { label: "Note", icon: "note", blurb: "Type meeting notes, plans and to-dos" },
    board: { label: "Whiteboard", icon: "board", blurb: "Sketch diagrams and ideas together" },
    stickies: { label: "Sticky notes", icon: "sticky", blurb: "Brainstorm on sticky notes and vote" },
  };
  var S = { ctx: null, notes: null, open: null, mounted: null, root: null };
  var bundle = null;
  function load() { return bundle || (bundle = import(BUNDLE)); }

  function pid() { return S.ctx.projectId(); }
  function isOwner() { var w = S.ctx.state.work; return w && w.project && w.project.role === "owner"; }

  // ---------- the list of notes ----------
  function list() {
    var grid = el("div", { class: "notes-grid" });
    var news = el("div", { class: "notes-new" }, Object.keys(KINDS).map(function (kind) {
      var k = KINDS[kind];
      return el("button", { type: "button", class: "notes-new-btn kind-" + kind, onclick: function () { create(kind); } }, [
        el("span", { class: "notes-new-icon", html: K.icon(k.icon) }),
        el("span", {}, [el("b", { text: "New " + k.label.toLowerCase() }), el("small", { text: k.blurb })]),
        el("span", { class: "notes-new-plus", html: K.icon("plus") }),
      ]);
    }));
    function draw() {
      if (!S.notes) { grid.replaceChildren(el("p", { class: "muted", text: "Loading notes…" })); return; }
      if (!S.notes.length) {
        grid.replaceChildren(el("div", { class: "empty notes-empty" }, [el("b", { text: "No notes yet" }), "Start a note, a whiteboard or a sticky-note board above. Everyone on the project can see and edit them live."]));
        return;
      }
      grid.replaceChildren.apply(grid, S.notes.map(card));
    }
    function card(n) {
      var k = KINDS[n.kind] || KINDS.text;
      var canDelete = n.mine || isOwner();
      var c = el("article", { class: "note-card kind-" + n.kind, tabindex: "0", role: "link", "aria-label": n.title + ", " + k.label }, [
        el("div", { class: "note-card-art", html: K.icon(k.icon) }),
        el("div", { class: "note-card-body" }, [
          el("b", { text: n.title }),
          el("span", { class: "muted small", text: k.label + " · " + (n.editor || n.author || "Someone") + " · " + S.ctx.ago(n.updatedAt) }),
        ]),
        canDelete ? el("button", { type: "button", class: "icon-btn note-del", "aria-label": "Delete " + n.title, html: K.icon("trash"), onclick: function (e) {
          e.stopPropagation();
          c.replaceChildren(el("div", { class: "confirm-bar note-confirm" }, [
            el("span", { text: "Delete “" + n.title + "”?" }),
            el("button", { class: "btn btn-sm danger-solid", type: "button", text: "Delete", onclick: function (ev) {
              ev.stopPropagation();
              K.api("/api/notes/" + n.id, { method: "DELETE" }).then(function () { S.notes = S.notes.filter(function (x) { return x.id !== n.id; }); draw(); K.toast("Note deleted"); }).catch(function (err) { K.toast(err.message); });
            } }),
            el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: function (ev) { ev.stopPropagation(); draw(); } }),
          ]));
        } }) : null,
      ]);
      c.addEventListener("click", function () { openNote(n.id); });
      c.addEventListener("keydown", function (e) { if (e.key === "Enter") openNote(n.id); });
      return c;
    }
    draw();
    if (!S.notes) K.api("/api/projects/" + encodeURIComponent(pid()) + "/notes").then(function (r) { S.notes = r.notes; draw(); }).catch(function (e) { grid.replaceChildren(el("p", { class: "error", text: e.message })); });
    return el("div", { class: "notes-page" }, [news, el("h2", { class: "notes-heading", text: "All notes" }), grid]);
  }

  function create(kind) {
    K.api("/api/projects/" + encodeURIComponent(pid()) + "/notes", { method: "POST", body: { kind: kind } }).then(function (r) {
      S.notes = [r.note].concat(S.notes || []);
      openNote(r.note.id, true);
    }).catch(function (e) { K.toast(e.message); });
  }

  // ---------- one open note ----------
  function openNote(id, fresh) {
    try { history.replaceState(null, "", "?id=" + encodeURIComponent(pid()) + "#notes/" + id); } catch (e) {}
    S.open = id;
    S.fresh = fresh;
    paint();
  }
  function close() {
    leave();
    S.open = null;
    try { history.replaceState(null, "", "?id=" + encodeURIComponent(pid()) + "#notes"); } catch (e) {}
    // Titles and edit times may have changed
    S.notes = null;
    paint();
  }
  function leave() {
    if (S.mounted) { try { S.mounted.destroy(); } catch (e) {} S.mounted = null; }
    window.removeEventListener("resize", fit);
  }

  function tool(label, iconName, onClick, extra) {
    var b = el("button", Object.assign({ type: "button", class: "nt-btn", title: label, "aria-label": label, html: K.icon(iconName) }, extra || {}));
    b.addEventListener("click", onClick);
    return b;
  }
  function textBtn(label, text, onClick) {
    var b = el("button", { type: "button", class: "nt-btn nt-text", title: label, "aria-label": label, text: text });
    b.addEventListener("click", onClick);
    return b;
  }
  var sep = function () { return el("span", { class: "nt-sep", "aria-hidden": "true" }); };

  function editorView(id) {
    var meta = (S.notes || []).filter(function (n) { return n.id === id; })[0];
    var title = el("input", { type: "text", class: "note-title", maxlength: "120", "aria-label": "Note title", value: meta ? meta.title : "" });
    var status = el("span", { class: "note-status", title: "Connecting…" });
    var peers = el("div", { class: "note-peers" });
    var tools = el("div", { class: "note-tools", role: "toolbar", "aria-label": "Note tools" });
    var body = el("div", { class: "note-body" });
    var wrap = el("div", { class: "note-view" }, [
      el("div", { class: "note-bar" }, [
        el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("left") + "Notes", onclick: close }),
        el("span", { class: "note-kind", html: K.icon(meta ? KINDS[meta.kind].icon : "note") }),
        title, status, el("span", { class: "spacer" }), peers,
      ]),
      tools, body,
    ]);
    title.addEventListener("change", function () {
      K.api("/api/notes/" + id, { method: "PATCH", body: { title: title.value } }).then(function () { if (meta) meta.title = title.value.trim() || "Untitled note"; }).catch(function (e) { K.toast(e.message); });
    });
    title.addEventListener("keydown", function (e) { if (e.key === "Enter") title.blur(); });

    var info = meta ? Promise.resolve(meta) : K.api("/api/notes/" + id).then(function (r) { title.value = r.note.title; return r.note; });
    Promise.all([info, load(), K.user]).then(function (r) {
      var note = r[0], mod = r[1], me = r[2];
      if (S.open !== id) return;
      wrap.querySelector(".note-kind").innerHTML = K.icon(KINDS[note.kind].icon);
      wrap.classList.add("kind-" + note.kind);
      S.mounted = mod.mountNote({
        element: body, noteId: id, kind: note.kind, user: { id: me.id, name: me.name, avatar: me.avatar },
        onStatus: function (s) { status.className = "note-status " + s; status.title = s === "connected" ? "Live: changes save automatically" : s === "connecting" ? "Connecting…" : "Offline: reconnecting"; },
        onPeers: function (list) {
          var seen = {};
          peers.replaceChildren.apply(peers, list.filter(function (p) { if (seen[p.id]) return false; seen[p.id] = 1; return true; }).slice(0, 6).map(function (p) {
            var a = K.avatarEl(p.avatar, p.name, "xs");
            a.title = p.name + " is here";
            a.style.boxShadow = "0 0 0 2px " + p.color;
            return a;
          }));
        },
      });
      buildTools(note.kind, tools, mod);
      if (S.fresh) { S.fresh = false; if (note.kind === "text") setTimeout(function () { title.select(); }, 50); }
      fit();
    }).catch(function (e) { body.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this note" }), e.message])); });
    return wrap;
  }

  function buildTools(kind, bar, mod) {
    var m = S.mounted;
    if (kind === "text") {
      var cmd = function (name) { return function () { m.command(name); }; };
      bar.append(
        tool("Undo", "undo", cmd("undo")), tool("Redo", "redo", cmd("redo")), sep(),
        textBtn("Heading", "H1", cmd("h1")), textBtn("Subheading", "H2", cmd("h2")), sep(),
        textBtn("Bold", "B", cmd("bold")), textBtn("Italic", "I", cmd("italic")), textBtn("Strikethrough", "S", cmd("strike")), textBtn("Highlight", "H", cmd("highlight")), sep(),
        tool("Bulleted list", "list", cmd("bullets")), tool("Checklist", "checklist", cmd("checklist")), tool("Quote", "quote", cmd("quote")), tool("Code", "code", cmd("code")),
      );
      bar.querySelector('[aria-label="Bold"]').style.fontWeight = "800";
      bar.querySelector('[aria-label="Italic"]').style.fontStyle = "italic";
      bar.querySelector('[aria-label="Strikethrough"]').style.textDecoration = "line-through";
      bar.querySelector('[aria-label="Highlight"]').classList.add("nt-hl");
      bar.append(el("span", { class: "spacer" }), tool("Copy as text", "copy", function () { copy(m.text()); }));
      return;
    }
    if (kind === "board") {
      var TOOLS = [["select", "Select and move (V)", "pointer"], ["hand", "Pan (H or hold Space)", "hand"], ["pen", "Pen (P)", "pen"], ["highlighter", "Highlighter (M)", "marker"], ["rect", "Rectangle (R)", "square"], ["ellipse", "Ellipse (O)", "circle"], ["arrow", "Arrow (A)", "arrowup"], ["line", "Line (L)", "line"], ["text", "Text (T)", "type"], ["eraser", "Eraser (E)", "eraser"]];
      var toolBtns = TOOLS.map(function (t) { return tool(t[1], t[2], function () { m.setTool(t[0]); }, { "data-tool": t[0] }); });
      var colors = mod.BOARD_COLORS.map(function (c) {
        var b = el("button", { type: "button", class: "nt-swatch", style: "--sw:" + c, "aria-label": "Colour " + c, "data-color": c });
        b.addEventListener("click", function () { m.set("color", c); });
        return b;
      });
      var sizes = Object.keys(mod.BOARD_SIZES).map(function (s) {
        var b = el("button", { type: "button", class: "nt-size", "aria-label": s.charAt(0).toUpperCase() + s.slice(1) + " stroke", "data-size": s }, [el("i", { style: "width:" + (mod.BOARD_SIZES[s] + 3) + "px;height:" + (mod.BOARD_SIZES[s] + 3) + "px" })]);
        b.addEventListener("click", function () { m.set("size", s); });
        return b;
      });
      var fill = textBtn("Fill shapes", "Fill", function () { m.set("fill", !m.options.fill); });
      var zoomLabel = el("span", { class: "nt-zoom", text: "100%" });
      var undoB = tool("Undo (⌘Z)", "undo", function () { m.undo(); });
      var redoB = tool("Redo (⇧⌘Z)", "redo", function () { m.redo(); });
      var clearArea = el("span", { class: "nt-clear" });
      var clearB = tool("Clear the board", "trash", function () {
        clearArea.replaceChildren(el("span", { class: "small", text: "Clear everything?" }),
          el("button", { type: "button", class: "btn btn-sm danger-solid", text: "Clear", onclick: function () { m.clear(); clearArea.replaceChildren(); K.toast("Board cleared. Undo brings it back."); } }),
          el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel", onclick: function () { clearArea.replaceChildren(); } }));
      });
      bar.append.apply(bar, toolBtns.concat([sep()], colors, [sep()], sizes, [fill, sep(), undoB, redoB, el("span", { class: "spacer" }), clearArea,
        tool("Zoom out", "zoomout", function () { m.zoom(1 / 1.25); }), zoomLabel, tool("Zoom in", "zoomin", function () { m.zoom(1.25); }), tool("Fit everything in view", "fit", function () { m.fit(); }),
        tool("Download as PNG", "download", function () {
          if (!m.count()) { K.toast("The board is empty"); return; }
          m.png().then(function (blob) { var a = el("a", { href: URL.createObjectURL(blob), download: (document.querySelector(".note-title").value || "Whiteboard") + ".png" }); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000); });
        }), clearB]));
      var sync = function () {
        toolBtns.forEach(function (b) { var on = b.getAttribute("data-tool") === m.options.tool; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
        colors.forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-color") === m.options.color); });
        sizes.forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-size") === m.options.size); });
        fill.classList.toggle("on", !!m.options.fill);
        fill.setAttribute("aria-pressed", String(!!m.options.fill));
        zoomLabel.textContent = Math.round(m.scale * 100) + "%";
        undoB.disabled = !m.canUndo(); redoB.disabled = !m.canRedo();
      };
      m.onChange(sync);
      var poll = setInterval(function () { if (S.mounted !== m) { clearInterval(poll); return; } undoB.disabled = !m.canUndo(); redoB.disabled = !m.canRedo(); }, 700);
      sync();
      return;
    }
    // stickies
    var swatches = Object.keys(mod.STICKY_COLORS).map(function (name) {
      var b = el("button", { type: "button", class: "nt-swatch sticky", style: "--sw:" + mod.STICKY_COLORS[name], "aria-label": "New notes in " + name, "data-color": name });
      b.addEventListener("click", function () { m.setColor(name); });
      return b;
    });
    var search = el("input", { type: "search", placeholder: "Find a note", "aria-label": "Find a sticky note" });
    search.addEventListener("input", function () { m.filter(search.value); });
    var count = el("span", { class: "muted small nt-count" });
    var addB = el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "Add note", onclick: function () { m.add(); } });
    bar.append.apply(bar, [addB, sep()].concat(swatches, [sep(),
      tool("Undo", "undo", function () { m.undo(); }), tool("Redo", "redo", function () { m.redo(); }), sep(),
      el("label", { class: "input nt-search" }, [el("span", { html: K.icon("search") }), search]),
      el("span", { class: "spacer" }), count,
      textBtn("Arrange notes in a grid by colour, most votes first", "Tidy up", function () { m.tidy(); }),
      tool("Copy all notes as a list", "copy", function () { copy(m.text()); }),
    ]));
    var syncS = function () {
      swatches.forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-color") === m.color); });
      var n = m.count();
      count.textContent = n ? n + (n === 1 ? " note" : " notes") : "Double-click anywhere to add a note";
    };
    m.onChange(syncS);
    syncS();
  }

  function copy(text) {
    if (!text || !text.trim()) { K.toast("Nothing to copy yet"); return; }
    navigator.clipboard.writeText(text).then(function () { K.toast("Copied. Paste it into a document or message."); }).catch(function () { K.toast("Couldn't copy"); });
  }

  // The open note fills the rest of the screen below the tabs
  function fit() {
    var v = S.root && S.root.querySelector(".note-view");
    if (!v) return;
    var top = v.getBoundingClientRect().top + window.scrollY;
    v.style.setProperty("--note-top", Math.max(0, Math.round(top + 12)) + "px");
  }

  function paint() {
    if (!S.root) return;
    if (S.open) {
      S.root.replaceChildren(editorView(S.open));
      window.addEventListener("resize", fit);
      setTimeout(fit, 0);
    } else {
      S.root.replaceChildren(list());
    }
  }

  window.KowariNotes = {
    view: function (ctx) {
      // A redraw of the project page (a task changed, say) keeps the open note as it is
      if (S.root && S.ctx === ctx) return S.root;
      S.ctx = ctx;
      // Re-entering the tab keeps the open note open (the editor reconnects)
      var fromHash = (location.hash.match(/^#notes\/([\w-]+)/) || [])[1];
      if (fromHash) S.open = fromHash;
      leave();
      S.root = el("div", { class: "notes-tab" });
      paint();
      return S.root;
    },
    leave: function () { leave(); S.root = null; },
    reset: function () { S.notes = null; S.open = null; leave(); },
  };
})();
