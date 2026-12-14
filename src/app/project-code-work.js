// The Code tab's Actions, Issues, Pull requests and Security sections (beside Files), backed by
// /api/projects/:id/repo/work. Everything acts as the person's own GitHub account.
//   window.KowariCodeWork.section(kind, { base, info }) -> element
(function () {
  var K = window.Kowari;
  var el = K.el;

  function ago(ms) {
    if (!ms) return "";
    var m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    if (m < 1440) return Math.round(m / 60) + " h ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  // A status dot: passing, failing, running or neutral
  function state(status, conclusion) {
    var s = status && status !== "completed" ? "running" : conclusion === "success" ? "pass" : ["failure", "timed_out", "startup_failure", "action_required"].indexOf(conclusion) > -1 ? "fail" : conclusion === "cancelled" ? "neutral" : "neutral";
    var label = s === "running" ? (status === "queued" ? "Queued" : "Running") : s === "pass" ? "Passed" : s === "fail" ? "Failed" : conclusion ? conclusion.replace(/_/g, " ") : "—";
    return el("span", { class: "cw-state " + s, title: label }, [el("i"), label]);
  }
  function busy(btn, run) {
    btn.disabled = true;
    return run().finally(function () { btn.disabled = false; });
  }
  function err(box, e) { box.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load this" }), e.message])); }
  // Text from GitHub (issue and pull request descriptions, comments, reviews) as Markdown, rendered safely
  var REPO_URL = "";
  function body(text) {
    var box = window.KowariMarkdown ? window.KowariMarkdown.render(text, { repoUrl: REPO_URL }) : el("div", { text: text });
    box.classList.add("cw-body");
    return box;
  }
  function textArea(ph, rows) { return el("textarea", { class: "cw-input", rows: String(rows || 4), placeholder: ph }); }

  function post(o, body) { return K.api(o.base + "/work", { method: "POST", body: body }); }
  function get(o, query) { return K.api(o.base + "/work?" + query); }

  // ---------- Actions ----------
  function actions(o) {
    var box = el("div", { class: "cw-list" }, [el("p", { class: "muted", text: "Loading CI runs…" })]);
    var detail = el("div", { class: "cw-detail" });
    var canWrite = o.info.you.canWrite;
    function load() {
      get(o, "kind=runs").then(function (d) {
        var head = el("div", { class: "cw-bar" }, [
          el("b", { text: d.total ? d.total.toLocaleString() + " runs" : "No CI runs yet" }),
          el("span", { class: "spacer" }),
          canWrite && d.workflows.some(function (w) { return w.state === "active"; }) ? runWorkflowButton(o, d.workflows, load) : null,
          el("a", { class: "btn btn-ghost btn-sm", href: d.codespace, target: "_blank", rel: "noopener noreferrer", title: "Open the repository in a GitHub Codespace (GitHub asks you to confirm; it uses your Codespaces hours)", html: K.brand("github") + "Codespace" }),
          el("button", { type: "button", class: "icon-btn", title: "Refresh", "aria-label": "Refresh", html: K.icon("undo"), onclick: load }),
        ]);
        var rows = d.runs.map(function (r) {
          var b = el("button", { type: "button", class: "cw-row" }, [
            state(r.status, r.conclusion),
            el("span", { class: "cw-main" }, [el("b", { text: r.title || r.name }), el("span", { class: "muted small", text: r.name + " #" + r.number + " · " + r.branch + " · " + r.sha + " · " + (r.actor || "") + " · " + ago(r.createdAt) })]),
          ]);
          b.addEventListener("click", function () { openRun(o, r.id, detail, load); });
          return b;
        });
        box.replaceChildren(head, rows.length ? el("div", { class: "cw-rows" }, rows) : el("p", { class: "muted small", text: "Add a workflow file under .github/workflows to run tests or deploy on every push. Kowari shows the runs here." }));
      }).catch(function (e) { err(box, e); });
    }
    load();
    return el("div", {}, [box, detail]);
  }
  function runWorkflowButton(o, flows, done) {
    var b = el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("arrow") + "Run workflow" });
    b.addEventListener("click", function () {
      var sel = el("select", { class: "cw-input" }, flows.filter(function (w) { return w.state === "active"; }).map(function (w) { return el("option", { value: String(w.id), text: w.name + " (" + w.path.split("/").pop() + ")" }); }));
      var ref = el("input", { class: "cw-input", value: o.info.repo.defaultBranch, "aria-label": "Branch" });
      var go = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Start" });
      var form = el("div", { class: "cw-form" }, [el("b", { text: "Run a workflow" }), el("p", { class: "muted small", text: "Only workflows with a workflow_dispatch trigger can be started by hand." }), sel, ref, el("div", { class: "card-actions" }, [go])]);
      b.replaceWith(form);
      go.addEventListener("click", function () {
        busy(go, function () {
          return post(o, { action: "dispatch", workflow: sel.value, ref: ref.value }).then(function () { K.toast("Started. It appears in the list in a few seconds."); setTimeout(done, 3000); }).catch(function (e) { K.toast(e.message); });
        });
      });
    });
    return b;
  }
  function openRun(o, id, box, reload) {
    box.replaceChildren(el("p", { class: "muted", text: "Loading the run…" }));
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    get(o, "kind=run&id=" + id).then(function (r) {
      var acts = [];
      if (o.info.you.canWrite) {
        if (r.status !== "completed") acts.push(el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel", onclick: function (e) { busy(e.currentTarget, function () { return post(o, { action: "cancel", run: r.id }).then(function () { K.toast("Cancelling."); setTimeout(reload, 2000); }).catch(function (x) { K.toast(x.message); }); }); } }));
        else {
          if (r.conclusion !== "success") acts.push(el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Re-run failed jobs", onclick: function (e) { busy(e.currentTarget, function () { return post(o, { action: "rerun_failed", run: r.id }).then(function () { K.toast("Re-running the failed jobs."); setTimeout(reload, 2000); }).catch(function (x) { K.toast(x.message); }); }); } }));
          acts.push(el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Re-run all", onclick: function (e) { busy(e.currentTarget, function () { return post(o, { action: "rerun_all", run: r.id }).then(function () { K.toast("Re-running."); setTimeout(reload, 2000); }).catch(function (x) { K.toast(x.message); }); }); } }));
        }
      }
      acts.push(el("a", { class: "btn btn-ghost btn-sm", href: r.url, target: "_blank", rel: "noopener noreferrer", html: K.brand("github") + "On GitHub" }));
      box.replaceChildren(el("div", { class: "cw-run" }, [
        el("div", { class: "cw-bar" }, [state(r.status, r.conclusion), el("b", { text: r.title || r.name }), el("span", { class: "spacer" })].concat(acts)),
        el("p", { class: "muted small", text: r.name + " #" + r.number + (r.attempt > 1 ? " (attempt " + r.attempt + ")" : "") + " · " + r.event + " on " + r.branch + " · " + r.sha }),
        el("div", { class: "cw-jobs" }, r.jobs.map(function (j) {
          return el("details", { class: "cw-job", open: j.conclusion === "failure" ? true : null }, [
            el("summary", {}, [state(j.status, j.conclusion), el("b", { text: j.name }), j.failedStep ? el("span", { class: "muted small", text: " failed at “" + j.failedStep + "”" }) : null]),
            el("ol", { class: "cw-steps" }, j.steps.map(function (s) { return el("li", { class: s.conclusion === "failure" ? "fail" : "" }, [state(s.status, s.conclusion), s.name]); })),
            j.logTail ? el("pre", { class: "cw-log" }, [j.logTail]) : null,
          ]);
        })),
      ]));
    }).catch(function (e) { err(box, e); });
  }

  // ---------- Issues ----------
  function issues(o) {
    var box = el("div", { class: "cw-list" });
    var detail = el("div", { class: "cw-detail" });
    var filter = el("select", { class: "pw-filter", "aria-label": "Show" }, [el("option", { value: "open", text: "Open" }), el("option", { value: "closed", text: "Closed" }), el("option", { value: "all", text: "All" })]);
    filter.addEventListener("change", load);
    function load() {
      box.replaceChildren(el("p", { class: "muted", text: "Loading issues…" }));
      get(o, "kind=issues&state=" + filter.value).then(function (d) {
        var bar = el("div", { class: "cw-bar" }, [filter, el("span", { class: "spacer" }), o.info.you.canWrite ? el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "New issue", onclick: function () { newIssue(o, detail, load); } }) : null]);
        box.replaceChildren(bar, d.issues.length ? el("div", { class: "cw-rows" }, d.issues.map(function (i) {
          var b = el("button", { type: "button", class: "cw-row" }, [
            el("span", { class: "cw-state " + (i.state === "open" ? "pass" : "neutral") }, [el("i"), i.state === "open" ? "Open" : "Closed"]),
            el("span", { class: "cw-main" }, [el("b", { text: i.title }), el("span", { class: "muted small", text: "#" + i.number + " · " + (i.author || "") + " · " + ago(i.updatedAt) + (i.comments ? " · " + i.comments + " comment" + (i.comments === 1 ? "" : "s") : "") + (i.labels.length ? " · " + i.labels.join(", ") : "") })]),
          ]);
          b.addEventListener("click", function () { openIssue(o, i.number, detail, load); });
          return b;
        })) : el("p", { class: "muted small", text: "No " + (filter.value === "all" ? "" : filter.value + " ") + "issues." }));
      }).catch(function (e) { err(box, e); });
    }
    load();
    return el("div", {}, [box, detail]);
  }
  function newIssue(o, box, reload) {
    var title = el("input", { class: "cw-input", placeholder: "Title", maxlength: "250" });
    var body = textArea("Describe it (Markdown)", 6);
    var go = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Open issue" });
    go.addEventListener("click", function () {
      busy(go, function () {
        return post(o, { action: "create_issue", title: title.value, body: body.value }).then(function (i) { K.toast("Opened issue #" + i.number + "."); reload(); openIssue(o, i.number, box, reload); }).catch(function (e) { K.toast(e.message); });
      });
    });
    box.replaceChildren(el("div", { class: "cw-form" }, [el("b", { text: "New issue" }), title, body, el("div", { class: "card-actions" }, [go])]));
    title.focus();
  }
  function conversation(o, item, kind, box, reload) {
    var comment = textArea("Add a comment (Markdown)", 3);
    var send = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Comment" });
    send.addEventListener("click", function () {
      busy(send, function () { return post(o, { action: "comment", number: item.number, body: comment.value }).then(function () { (kind === "issue" ? openIssue : openPull)(o, item.number, box, reload); }).catch(function (e) { K.toast(e.message); }); });
    });
    return [
      el("div", { class: "cw-comments" }, (item.commentsList || []).map(function (c) { return el("div", { class: "cw-comment" }, [el("b", { text: c.author || "" }), el("span", { class: "muted small", text: " · " + ago(c.createdAt) }), body(c.body)]); })),
      o.info.you.canWrite ? el("div", { class: "cw-form" }, [comment, el("div", { class: "card-actions" }, [send])]) : null,
    ];
  }
  function openIssue(o, n, box, reload) {
    box.replaceChildren(el("p", { class: "muted", text: "Loading issue #" + n + "…" }));
    get(o, "kind=issue&number=" + n).then(function (i) {
      var acts = [el("a", { class: "btn btn-ghost btn-sm", href: i.url, target: "_blank", rel: "noopener noreferrer", html: K.brand("github") + "On GitHub" })];
      if (o.info.you.canWrite) {
        var open = i.state === "open";
        acts.unshift(el("button", { type: "button", class: "btn btn-ghost btn-sm", text: open ? "Close issue" : "Reopen", onclick: function (e) {
          busy(e.currentTarget, function () { return post(o, { action: "update_issue", number: i.number, state: open ? "closed" : "open", reason: open ? "completed" : "reopened" }).then(function () { reload(); openIssue(o, n, box, reload); }).catch(function (x) { K.toast(x.message); }); });
        } }));
      }
      box.replaceChildren(el("div", { class: "cw-run" }, [
        el("div", { class: "cw-bar" }, [el("span", { class: "cw-state " + (i.state === "open" ? "pass" : "neutral") }, [el("i"), i.state === "open" ? "Open" : "Closed"]), el("b", { text: "#" + i.number + " " + i.title }), el("span", { class: "spacer" })].concat(acts)),
        el("p", { class: "muted small", text: (i.author || "") + " opened " + ago(i.createdAt) + (i.assignees.length ? " · assigned to " + i.assignees.join(", ") : "") + (i.labels.length ? " · " + i.labels.join(", ") : "") }),
        i.body ? body(i.body) : null,
      ].concat(conversation(o, i, "issue", box, reload))));
    }).catch(function (e) { err(box, e); });
  }

  // ---------- Pull requests ----------
  function pulls(o) {
    var box = el("div", { class: "cw-list" });
    var detail = el("div", { class: "cw-detail" });
    var filter = el("select", { class: "pw-filter", "aria-label": "Show" }, [el("option", { value: "open", text: "Open" }), el("option", { value: "closed", text: "Closed" }), el("option", { value: "all", text: "All" })]);
    filter.addEventListener("change", load);
    function load() {
      box.replaceChildren(el("p", { class: "muted", text: "Loading pull requests…" }));
      get(o, "kind=pulls&state=" + filter.value).then(function (d) {
        var bar = el("div", { class: "cw-bar" }, [filter, el("span", { class: "spacer" }), o.info.you.canWrite ? el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "New pull request", onclick: function () { newPull(o, detail, load); } }) : null]);
        box.replaceChildren(bar, d.pullRequests.length ? el("div", { class: "cw-rows" }, d.pullRequests.map(function (p) {
          var b = el("button", { type: "button", class: "cw-row" }, [
            el("span", { class: "cw-state " + (p.state === "merged" ? "merged" : p.state === "open" ? "pass" : "neutral") }, [el("i"), p.draft ? "Draft" : p.state[0].toUpperCase() + p.state.slice(1)]),
            el("span", { class: "cw-main" }, [el("b", { text: p.title }), el("span", { class: "muted small", text: "#" + p.number + " · " + p.head + " → " + p.base + " · " + (p.author || "") + " · " + ago(p.updatedAt) })]),
          ]);
          b.addEventListener("click", function () { openPull(o, p.number, detail, load); });
          return b;
        })) : el("p", { class: "muted small", text: "No " + (filter.value === "all" ? "" : filter.value + " ") + "pull requests." }));
      }).catch(function (e) { err(box, e); });
    }
    load();
    return el("div", {}, [box, detail]);
  }
  function newPull(o, box, reload) {
    var head = el("select", { class: "cw-input", "aria-label": "Branch with the changes" });
    var base = el("select", { class: "cw-input", "aria-label": "Into" });
    K.api(o.base + "/tree?branches=1&path=").then(function (t) {
      (t.branches || []).forEach(function (b) { head.append(el("option", { value: b, text: b })); base.append(el("option", { value: b, text: b, selected: b === o.info.repo.defaultBranch ? true : null })); });
      var other = (t.branches || []).filter(function (b) { return b !== o.info.repo.defaultBranch; })[0];
      if (other) head.value = other;
    }).catch(function () {});
    var newBranch = el("input", { class: "cw-input", placeholder: "or a new branch name (e.g. feature/login)" });
    var title = el("input", { class: "cw-input", placeholder: "Title", maxlength: "250" });
    var body = textArea("What changed and why (Markdown)", 5);
    var go = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Open pull request" });
    var make = el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Create branch" });
    make.addEventListener("click", function () {
      busy(make, function () {
        return post(o, { action: "create_branch", name: newBranch.value, from: base.value }).then(function (r) { head.append(el("option", { value: r.branch, text: r.branch })); head.value = r.branch; newBranch.value = ""; K.toast("Created " + r.branch + " from " + r.from + ". Commit to it from the Files section, then open the pull request."); }).catch(function (e) { K.toast(e.message); });
      });
    });
    go.addEventListener("click", function () {
      busy(go, function () {
        return post(o, { action: "create_pull", title: title.value, body: body.value, head: head.value, base: base.value }).then(function (p) { K.toast("Opened #" + p.number + "."); reload(); openPull(o, p.number, box, reload); }).catch(function (e) { K.toast(e.message); });
      });
    });
    box.replaceChildren(el("div", { class: "cw-form" }, [
      el("b", { text: "New pull request" }),
      el("label", { class: "cw-field" }, [el("span", { class: "muted small", text: "Branch with the changes" }), head]),
      el("div", { class: "cw-inline" }, [newBranch, make]),
      el("label", { class: "cw-field" }, [el("span", { class: "muted small", text: "Into" }), base]),
      title, body, el("div", { class: "card-actions" }, [go]),
    ]));
  }
  function openPull(o, n, box, reload) {
    box.replaceChildren(el("p", { class: "muted", text: "Loading #" + n + "…" }));
    get(o, "kind=pull&number=" + n).then(function (p) {
      var acts = [el("a", { class: "btn btn-ghost btn-sm", href: p.url, target: "_blank", rel: "noopener noreferrer", html: K.brand("github") + "On GitHub" })];
      if (o.info.you.canWrite && p.state === "open") {
        var method = el("select", { class: "pw-filter", "aria-label": "How to merge" }, [el("option", { value: "squash", text: "Squash and merge" }), el("option", { value: "merge", text: "Merge commit" }), el("option", { value: "rebase", text: "Rebase and merge" })]);
        var merge = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Merge", disabled: p.mergeable === false || p.draft ? true : null });
        merge.title = p.draft ? "Drafts can't be merged" : p.mergeable === false ? "It has conflicts with " + p.base : p.checks && p.checks.overall === "failing" ? "Its checks are failing" : "";
        merge.addEventListener("click", function () {
          if (p.checks && p.checks.overall === "failing" && !window.confirm("Its checks are failing. Merge anyway?")) return;
          busy(merge, function () { return post(o, { action: "merge", number: p.number, method: method.value }).then(function (r) { K.toast(r.merged ? "Merged." : r.message || "Not merged."); reload(); openPull(o, n, box, reload); }).catch(function (e) { K.toast(e.message); }); });
        });
        acts.unshift(method, merge);
      }
      var review = null;
      if (o.info.you.canWrite && p.state === "open") {
        var rbody = textArea("Review comments (needed to request changes)", 3);
        var rv = function (event) { return function (e) { busy(e.currentTarget, function () { return post(o, { action: "review", number: p.number, event: event, body: rbody.value }).then(function () { K.toast("Review sent."); openPull(o, n, box, reload); }).catch(function (x) { K.toast(x.message); }); }); }; };
        review = el("div", { class: "cw-form" }, [el("b", { text: "Review" }), rbody, el("div", { class: "card-actions" }, [
          el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Comment", onclick: rv("COMMENT") }),
          el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Request changes", onclick: rv("REQUEST_CHANGES") }),
          el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Approve", onclick: rv("APPROVE") }),
        ])]);
      }
      var checks = p.checks ? el("span", { class: "cw-state " + (p.checks.overall === "passing" ? "pass" : p.checks.overall === "failing" ? "fail" : p.checks.overall === "pending" ? "running" : "neutral") }, [el("i"), p.checks.overall === "none" ? "No checks" : "Checks " + p.checks.overall]) : null;
      box.replaceChildren(el("div", { class: "cw-run" }, [
        el("div", { class: "cw-bar" }, [el("b", { text: "#" + p.number + " " + p.title }), el("span", { class: "spacer" })].concat(acts)),
        el("p", { class: "muted small" }, [(p.author || "") + " wants to merge " + p.commits + " commit" + (p.commits === 1 ? "" : "s") + " from " + p.head + " into " + p.base + " · +" + p.additions + " −" + p.deletions + " ", checks, p.mergeable === false ? el("span", { class: "cw-state fail" }, [el("i"), "Conflicts"]) : null]),
        p.body ? body(p.body) : null,
        p.reviews.length ? el("div", { class: "cw-reviews" }, p.reviews.map(function (r) { return el("div", { class: "small" }, [el("b", { text: r.author + " " }), el("span", { class: "muted", text: r.state.replace(/_/g, " ").toLowerCase() }), r.body ? body(r.body) : null]); })) : null,
        el("details", { class: "cw-job" }, [el("summary", { text: p.files.length + " file" + (p.files.length === 1 ? "" : "s") + " changed" }), el("div", {}, p.files.map(function (f) {
          return el("details", { class: "cw-file" }, [el("summary", {}, [el("code", { text: f.path }), el("span", { class: "muted small", text: " " + f.status + " +" + f.additions + " −" + f.deletions })]), f.patch ? el("pre", { class: "cw-log cw-diff" }, f.patch.split("\n").map(function (line) { return el("span", { class: /^\+/.test(line) ? "add" : /^-/.test(line) ? "del" : /^@@/.test(line) ? "hunk" : "" }, [line + "\n"]); })) : null]);
        }))]),
        review,
      ].concat(conversation(o, p, "pull", box, reload))));
    }).catch(function (e) { err(box, e); });
  }

  // ---------- Security ----------
  function security(o) {
    var box = el("div", { class: "cw-list" }, [el("p", { class: "muted", text: "Loading security alerts…" })]);
    if (!o.info.you.canWrite) { box.replaceChildren(el("p", { class: "muted small", text: "Security alerts are shown to the project's team members with GitHub connected." })); return box; }
    get(o, "kind=security").then(function (d) {
      function group(title, list, row) {
        if (list && list.unavailable) return el("div", { class: "cw-sec" }, [el("b", { text: title }), el("p", { class: "muted small", text: list.unavailable })]);
        return el("div", { class: "cw-sec" }, [el("b", { text: title + " (" + list.length + " open)" }), list.length ? el("div", { class: "cw-rows" }, list.map(row)) : el("p", { class: "muted small", text: "None open." })]);
      }
      var sev = function (s) { return el("span", { class: "cw-state " + (/critical|high|error/i.test(s || "") ? "fail" : /medium|warning|moderate/i.test(s || "") ? "running" : "neutral") }, [el("i"), s || "—"]); };
      box.replaceChildren(
        group("Dependabot", d.dependabot, function (a) { return el("a", { class: "cw-row", href: a.url, target: "_blank", rel: "noopener noreferrer" }, [sev(a.severity), el("span", { class: "cw-main" }, [el("b", { text: a.package + " (" + a.ecosystem + ")" }), el("span", { class: "muted small", text: (a.summary || "") + (a.fixedIn ? " · fixed in " + a.fixedIn : "") })])]); }),
        group("Code scanning", d.codeScanning, function (a) { return el("a", { class: "cw-row", href: a.url, target: "_blank", rel: "noopener noreferrer" }, [sev(a.severity), el("span", { class: "cw-main" }, [el("b", { text: a.rule || "Alert #" + a.number }), el("span", { class: "muted small", text: (a.path || "") + (a.line ? ":" + a.line : "") + (a.tool ? " · " + a.tool : "") })])]); }),
        group("Secret scanning", d.secretScanning, function (a) { return el("a", { class: "cw-row", href: a.url, target: "_blank", rel: "noopener noreferrer" }, [sev("high"), el("span", { class: "cw-main" }, [el("b", { text: a.type }), el("span", { class: "muted small", text: "Found " + ago(a.createdAt) + ". Revoke the secret where it was issued, then close the alert on GitHub." })])]); }),
      );
    }).catch(function (e) { err(box, e); });
    return box;
  }

  // ---------- Settings (the project owner): details, topics, collaborators ----------
  function settings(o) {
    var box = el("div", { class: "cw-list" }, [el("p", { class: "muted", text: "Loading the repository's settings…" })]);
    function load() {
      get(o, "kind=settings").then(function (d) {
        var det = d.details;
        var desc = el("input", { class: "cw-input", value: det.description, maxlength: "350", placeholder: "What the project is", "aria-label": "Description" });
        var site = el("input", { class: "cw-input", value: det.homepage, placeholder: "https://…", "aria-label": "Website" });
        var topics = el("input", { class: "cw-input", value: det.topics.join(", "), placeholder: "capstone, machine-learning, ghana", "aria-label": "Topics" });
        var save = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Save details" });
        save.addEventListener("click", function () {
          busy(save, function () {
            return post(o, { action: "update_details", description: desc.value, homepage: site.value, topics: topics.value.split(",").map(function (t) { return t.trim(); }).filter(Boolean) })
              .then(function (r) { topics.value = (r.topics || []).join(", "); K.toast("Saved on GitHub."); }).catch(function (e) { K.toast(e.message); });
          });
        });
        var user = el("input", { class: "cw-input", placeholder: "GitHub username", "aria-label": "GitHub username", spellcheck: "false" });
        var perm = el("select", { class: "pw-filter", "aria-label": "Access" }, [
          el("option", { value: "push", text: "Write (commit, merge)" }), el("option", { value: "triage", text: "Triage (issues and pull requests)" }),
          el("option", { value: "pull", text: "Read" }), el("option", { value: "maintain", text: "Maintain" }),
        ]);
        var invite = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Invite" });
        invite.addEventListener("click", function () {
          if (!user.value.trim()) return K.toast("Type their GitHub username.");
          busy(invite, function () {
            return post(o, { action: "add_collaborator", username: user.value, permission: perm.value })
              .then(function (r) { K.toast(r.alreadyCollaborator ? r.username + " already has access." : "Invited " + r.username + ". GitHub emails them to accept."); user.value = ""; load(); })
              .catch(function (e) { K.toast(e.message); });
          });
        });
        var people = d.collaborators.map(function (c) {
          return el("div", { class: "cw-row cw-static" }, [el("span", { class: "cw-state neutral" }, [el("i"), c.role || ""]), el("span", { class: "cw-main" }, [el("b", { text: c.login })])]);
        });
        var pending = d.invitations.map(function (i) {
          var cancel = el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Cancel invitation" });
          cancel.addEventListener("click", function () { busy(cancel, function () { return post(o, { action: "cancel_invitation", id: i.id }).then(load).catch(function (e) { K.toast(e.message); }); }); });
          return el("div", { class: "cw-row cw-static" }, [el("span", { class: "cw-state running" }, [el("i"), "Invited"]), el("span", { class: "cw-main" }, [el("b", { text: i.login || "" }), el("span", { class: "muted small", text: i.permission + " · " + ago(i.createdAt) })]), cancel]);
        });
        box.replaceChildren(
          el("div", { class: "cw-form" }, [
            el("b", { text: "Details" }),
            el("p", { class: "muted small", text: (det.private ? "Private" : "Public") + " repository · shown on its GitHub page" }),
            el("label", { class: "cw-field" }, [el("span", { class: "muted small", text: "Description" }), desc]),
            el("label", { class: "cw-field" }, [el("span", { class: "muted small", text: "Website" }), site]),
            el("label", { class: "cw-field" }, [el("span", { class: "muted small", text: "Topics (comma-separated)" }), topics]),
            el("div", { class: "card-actions" }, [save]),
          ]),
          el("div", { class: "cw-form" }, [
            el("b", { text: "People with access" }),
            el("p", { class: "muted small", text: "Your teammates need access on GitHub to commit from Kowari. Invite them by their GitHub username; GitHub emails them to accept." }),
            el("div", { class: "cw-rows" }, people.concat(pending)),
            el("div", { class: "cw-inline" }, [user, perm, invite]),
          ]),
        );
      }).catch(function (e) { err(box, e); });
    }
    load();
    return box;
  }

  window.KowariCodeWork = {
    section: function (kind, o) {
      REPO_URL = o.info && o.info.repo ? o.info.repo.url : "";
      return kind === "actions" ? actions(o) : kind === "issues" ? issues(o) : kind === "pulls" ? pulls(o) : kind === "settings" ? settings(o) : security(o);
    },
  };
})();
