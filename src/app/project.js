// Project workspace: the idea behind the project, its documents, the papers and datasets collected for it,
// diagrams, files, milestones and the team. Owners and assigned teammates see the same page.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var page = document.querySelector(".project-page");
  var id = new URLSearchParams(location.search).get("id") || "";
  var TRACKS = { applied: "Applied", entrepreneurship: "Entrepreneurship", thesis: "Thesis" };
  var STAGES = { idea: "Idea", proposal: "Proposal", research: "Research", building: "Building", writing: "Writing", submitted: "Submitted" };

  function when(ms) {
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function due(date) {
    if (!date) return "No date";
    var days = Math.round((new Date(date) - new Date(new Date().toISOString().slice(0, 10))) / 86400000);
    var label = new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    if (days < 0) return label + " · " + -days + " days ago";
    if (days === 0) return label + " · today";
    return label + " · in " + days + " day" + (days === 1 ? "" : "s");
  }
  function card(title, action, children, cls) {
    return el("section", { class: "pw-card " + (cls || "") }, [el("div", { class: "pw-card-head" }, [el("h2", { text: title }), action || null]), ...children]);
  }
  function empty(text, link, label) {
    return el("p", { class: "muted small pw-empty" }, [text, link ? " " : "", link ? el("a", { href: link, text: label }) : null]);
  }
  function section(title, content) {
    if (!content || (Array.isArray(content) && !content.length)) return null;
    return el("div", { class: "idea-section" }, [el("h4", { text: title }), Array.isArray(content) ? el("ul", {}, content.map(function (c) { return el("li", { text: c }); })) : el("p", { text: content })]);
  }

  function render(data) {
    var p = data.project;
    var idea = p.idea;
    document.title = p.title + " | Kowari";
    var people = [data.owner].concat(data.members).filter(Boolean);
    var avatars = el("div", { class: "pw-people" }, people.slice(0, 6).map(function (m) {
      var a = m.avatar ? K.avatarEl(m.avatar, m.name || m.email, "sm") : el("span", { class: "avatar sm", text: (m.email || "?")[0].toUpperCase() });
      a.title = (m.name || m.email) + (m === data.owner ? " (owner)" : m.name ? "" : " (invited)");
      return a;
    }));
    var head = el("header", { class: "pw-head" }, [
      el("div", { class: "pw-title" }, [
        el("div", { class: "pw-badges" }, [p.track ? el("span", { class: "track-badge t-" + p.track, text: TRACKS[p.track] }) : null, el("span", { class: "stage-badge", text: STAGES[p.stage] || p.stage })]),
        el("h1", { text: p.title }),
        el("p", { class: "muted", text: idea ? idea.one_liner : p.description.split("\n")[0] }),
      ]),
      el("div", { class: "pw-head-side" }, [avatars, el("div", { class: "card-actions" }, [
        p.role === "owner" ? el("a", { class: "btn btn-ghost btn-sm", href: "/team", html: K.icon("users") + "Invite" }) : null,
        p.ideaChatId ? el("a", { class: "btn btn-ghost btn-sm", href: "/ideas?chat=" + encodeURIComponent(p.ideaChatId), html: K.icon("spark") + "Idea chat" }) : null,
        el("a", { class: "btn btn-ghost btn-sm", href: "/projects", text: "All projects" }),
      ])]),
    ]);

    // The idea
    var overview = idea ? card("The idea", null, [
      el("div", { class: "pw-idea" }, [
        section("Problem", idea.problem),
        section("Gap in the research", idea.gap),
        section("Approach", idea.approach),
        section("What's new", idea.novelty),
        section("First steps", idea.steps),
        section("Risks", idea.risks),
      ]),
      idea.questions && idea.questions.length ? el("div", { class: "idea-section questions" }, [el("h4", { text: "Questions to settle with your supervisor" }), el("ul", {}, idea.questions.map(function (q) { return el("li", { text: q }); }))]) : null,
    ], "pw-wide") : (p.description ? card("About", null, [el("p", { class: "pw-desc", text: p.description })], "pw-wide") : null);

    // Documents
    var docs = card("Documents", el("a", { class: "btn btn-ghost btn-sm", href: "/documents", text: "New document" }), [
      data.documents.length ? el("div", { class: "pw-list" }, data.documents.map(function (d) {
        return el("a", { class: "pw-row", href: "/doc?id=" + encodeURIComponent(d.id) }, [
          el("span", { class: "doc-icon", html: K.fileIcon("document", 28) }),
          el("span", { class: "doc-text" }, [el("b", { text: d.title }), el("span", { class: "muted", text: "Edited " + when(d.updatedAt) + (d.lastEditedBy ? " by " + d.lastEditedBy : "") })]),
        ]);
      })) : empty("No documents yet.", "/documents", "Start one"),
    ]);

    // Evidence: papers and datasets
    var items = [];
    data.collections.forEach(function (c) { c.items.forEach(function (it) { items.push(it); }); });
    var papers = items.filter(function (it) { return it.kind !== "dataset"; });
    var datasets = items.filter(function (it) { return it.kind === "dataset"; });
    var evidence = card("Papers and datasets", data.collections.some(function (c) { return c.mine; }) ? el("a", { class: "btn btn-ghost btn-sm", href: "/library", text: "Open library" }) : null, [
      papers.length ? el("ol", { class: "pw-papers" }, papers.map(function (it) {
        var authors = (it.authors || []).map(function (a) { return typeof a === "string" ? a : a.name; }).filter(Boolean);
        return el("li", {}, [
          el("a", { href: "/paper?id=" + encodeURIComponent(it.id), text: it.title }),
          el("span", { class: "muted small", text: [authors.length > 2 ? authors[0] + " et al." : authors.join(", "), it.year, it.venue].filter(Boolean).join(" · ") }),
        ]);
      })) : empty("No papers collected yet.", "/research", "Search research"),
      datasets.length ? el("div", { class: "pw-datasets" }, [el("h4", { text: "Datasets" }), el("ul", {}, datasets.map(function (d) {
        return el("li", {}, [el("a", { href: "/dataset?id=" + encodeURIComponent(d.id), text: d.title }), el("span", { class: "muted small", text: " " + (d.sourceLabel || "") })]);
      }))]) : null,
    ]);

    // Milestones
    var next = data.milestones.filter(function (m) { return m.status !== "done"; });
    var done = data.milestones.length - next.length;
    var milestones = card("Milestones", el("a", { class: "btn btn-ghost btn-sm", href: "/milestones?project=" + encodeURIComponent(p.id), text: "Plan" }), [
      data.milestones.length ? el("div", { class: "pw-progress" }, [el("span", { class: "meter" }, [el("i", { style: "width:" + Math.round((done / data.milestones.length) * 100) + "%" })]), el("span", { class: "muted small", text: done + " of " + data.milestones.length + " done" })]) : null,
      next.length ? el("ol", { class: "pw-milestones" }, next.slice(0, 5).map(function (m) {
        return el("li", { class: "ms-" + m.status }, [el("b", { text: m.title }), el("span", { class: "muted small", text: due(m.dueDate) + (m.assignee ? " · " + m.assignee : "") })]);
      })) : empty(data.milestones.length ? "Everything's done." : "No milestones yet.", data.milestones.length ? null : "/milestones?project=" + encodeURIComponent(p.id), "Plan milestones"),
    ]);

    // Diagrams and files
    var diagrams = card("Diagrams", el("a", { class: "btn btn-ghost btn-sm", href: "/resources", text: "New diagram" }), [
      data.diagrams.length ? el("div", { class: "pw-diagrams" }, data.diagrams.map(function (d) {
        return el("a", { class: "pw-diagram", href: "/diagram?id=" + encodeURIComponent(d.id) }, [
          d.hasPreview ? el("img", { src: "/api/diagrams/" + encodeURIComponent(d.id) + "/svg?v=" + d.updatedAt, alt: "", loading: "lazy" }) : el("span", { class: "muted small", text: "No preview" }),
          el("span", { text: d.title }),
        ]);
      })) : empty("No diagrams yet.", "/resources", "Draw one"),
    ]);
    var files = card("Files", el("a", { class: "btn btn-ghost btn-sm", href: "/documents", text: "Upload" }), [
      data.files.length ? el("div", { class: "pw-list" }, data.files.map(function (f) {
        return el("a", { class: "pw-row", href: "/file?id=" + encodeURIComponent(f.id) }, [el("span", { class: "doc-icon", html: K.fileIcon(f.kind, 28) }), el("span", { class: "doc-text" }, [el("b", { text: f.name }), el("span", { class: "muted", text: when(f.updatedAt) })])]);
      })) : empty("No files yet.", "/documents", "Upload a PDF or Word file"),
    ]);

    page.replaceChildren(head, el("div", { class: "pw-grid" }, [overview, docs, milestones, evidence, diagrams, files].filter(Boolean)));
  }

  if (!id) {
    page.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "No project selected" }), el("a", { href: "/projects", text: "Go to Projects" })]));
    return;
  }
  K.api("/api/projects/" + encodeURIComponent(id) + "/overview").then(render).catch(function (err) {
    page.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this project" }), err.message]));
  });
})();
