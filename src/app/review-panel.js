// Supervisor reviews.
//  - On a document (doc.html, tex.html): a [data-reviews] button opens a side drawer. The project's
//    supervisor writes a review (approved / changes requested / comment, their own tags, feedback);
//    everyone on the project reads them and marks them resolved.
//  - On a project's overview: KowariReviews.card(projectId) lists the latest reviews.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var VERDICT = {
    approved: { label: "Approved", icon: "check" },
    changes: { label: "Changes requested", icon: "edit" },
    comment: { label: "Comment", icon: "chat" },
  };

  function when(ms) {
    var s = (Date.now() - ms) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  function tagChip(t, extra) {
    return el("span", Object.assign({ class: "rv-tag", style: "--tag:" + t.color, text: t.name }, extra || {}));
  }
  function verdictPill(v) {
    var d = VERDICT[v] || VERDICT.comment;
    return el("span", { class: "rv-verdict v-" + v, html: K.icon(d.icon) + "<span>" + d.label + "</span>" });
  }

  // One review, as a card. opts: { me, onResolve, onDelete, showDoc }
  function reviewCard(r, opts) {
    opts = opts || {};
    var resolved = Boolean(r.resolvedAt);
    return el("article", { class: "rv-card" + (resolved ? " resolved" : "") }, [
      el("div", { class: "rv-card-head" }, [
        K.avatarEl(r.reviewer.avatar, r.reviewer.name, "xs"),
        el("b", { text: r.reviewer.name }),
        el("span", { class: "muted small", text: when(r.createdAt) }),
        el("span", { class: "spacer" }),
        verdictPill(r.verdict),
      ]),
      opts.showDoc ? el("a", { class: "rv-doc small", href: r.documentUrl, html: K.icon("doc") + "<span></span>" }) : null,
      r.tags.length ? el("div", { class: "rv-tags" }, r.tags.map(function (t) { return tagChip(t); })) : null,
      r.body ? el("p", { class: "rv-body", text: r.body }) : null,
      el("div", { class: "rv-card-foot" }, [
        resolved ? el("span", { class: "muted small rv-resolved" }, [el("span", { html: K.icon("check") }), "Resolved" + (r.resolvedBy ? " by " + r.resolvedBy : "")]) : null,
        el("span", { class: "spacer" }),
        opts.onResolve ? el("button", { type: "button", class: "btn btn-ghost btn-sm", text: resolved ? "Reopen" : "Mark resolved", onclick: function () { opts.onResolve(r, !resolved); } }) : null,
        opts.onDelete && opts.me && r.reviewer.id === opts.me.id ? el("button", { type: "button", class: "icon-btn", "aria-label": "Delete this review", title: "Delete", html: K.icon("trash"), onclick: function () { opts.onDelete(r); } }) : null,
      ]),
    ]);
  }
  function fillDocLinks(root, reviews) {
    root.querySelectorAll(".rv-doc span").forEach(function (s, i) { s.textContent = reviews[i] ? reviews[i].documentTitle : ""; });
  }

  // ---------- the document drawer ----------
  function mountDocument() {
    var btn = document.querySelector("[data-reviews]");
    var docId = new URLSearchParams(location.search).get("id");
    if (!btn || !docId) return;
    var data = null, me = null, drawer = null;
    var draft = { verdict: "comment", tags: [], body: "" };

    function refresh() {
      return Promise.all([K.api("/api/documents/" + encodeURIComponent(docId) + "/reviews"), K.user]).then(function (r) {
        data = r[0]; me = r[1];
        // Only documents that belong to a project have a supervisor
        btn.hidden = !data.inProject || (!data.reviews.length && !data.canReview);
        var open = data.reviews.filter(function (x) { return !x.resolvedAt; }).length;
        var badge = btn.querySelector(".rv-badge");
        if (!badge) { badge = el("span", { class: "rv-badge" }); btn.append(badge); }
        badge.textContent = open ? String(open) : "";
        badge.hidden = !open;
        btn.title = data.canReview ? "Review this document" : open + " open review" + (open === 1 ? "" : "s");
        if (drawer) paint();
      });
    }

    function close() { if (drawer) { drawer.remove(); drawer = null; btn.setAttribute("aria-pressed", "false"); document.removeEventListener("keydown", onKey); } }
    function onKey(e) { if (e.key === "Escape" && drawer && !e.defaultPrevented) close(); }
    function openDrawer() {
      if (drawer) { close(); return; }
      drawer = el("aside", { class: "rv-drawer", role: "dialog", "aria-label": "Reviews" });
      document.body.append(drawer);
      btn.setAttribute("aria-pressed", "true");
      document.addEventListener("keydown", onKey);
      paint();
    }

    function composer() {
      var verdicts = el("div", { class: "rv-verdicts", role: "radiogroup", "aria-label": "Verdict" }, Object.keys(VERDICT).map(function (v) {
        var b = el("button", { type: "button", role: "radio", "aria-checked": String(draft.verdict === v), class: "rv-vbtn v-" + v + (draft.verdict === v ? " on" : ""), html: K.icon(VERDICT[v].icon) + "<span>" + VERDICT[v].label + "</span>" });
        b.addEventListener("click", function () { draft.verdict = v; paint(); });
        return b;
      }));
      var managing = drawer && drawer.classList.contains("managing");
      var tags = el("div", { class: "rv-tags pick" }, data.myTags.map(function (t) {
        var on = draft.tags.indexOf(t.id) > -1;
        var chip = el("button", { type: "button", class: "rv-tag" + (on ? " on" : ""), style: "--tag:" + t.color, "aria-pressed": String(on), text: t.name });
        chip.addEventListener("click", function () {
          if (managing) return;
          draft.tags = on ? draft.tags.filter(function (x) { return x !== t.id; }) : draft.tags.concat(t.id);
          paint();
        });
        if (managing) chip.append(el("span", { class: "rv-tag-x", role: "button", tabindex: "0", "aria-label": "Delete tag " + t.name, html: K.icon("x"), onclick: function () {
          K.api("/api/review-tags/" + t.id, { method: "DELETE" }).then(function () { draft.tags = draft.tags.filter(function (x) { return x !== t.id; }); return refresh(); }).catch(function (e) { K.toast(e.message); });
        } }));
        return chip;
      }));
      var newTag = el("input", { type: "text", class: "rv-newtag", placeholder: "+ New tag", maxlength: "40", "aria-label": "New tag name" });
      newTag.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" || !newTag.value.trim()) return;
        e.preventDefault();
        K.api("/api/review-tags", { method: "POST", body: { name: newTag.value } }).then(function (r) { draft.tags.push(r.tag.id); return refresh(); }).then(function () { var n = drawer.querySelector(".rv-newtag"); if (n) n.focus(); }).catch(function (err) { K.toast(err.message); });
      });
      tags.append(newTag);
      var body = el("textarea", { class: "rv-text", rows: "5", maxlength: "5000", placeholder: draft.verdict === "approved" ? "Anything to add? (optional)" : draft.verdict === "changes" ? "What should the student change?" : "Your feedback", "aria-label": "Feedback" });
      body.value = draft.body;
      body.addEventListener("input", function () { draft.body = body.value; });
      var send = el("button", { type: "submit", class: "btn btn-primary btn-sm", text: "Post review" });
      var form = el("form", { class: "rv-compose" }, [
        el("p", { class: "rv-label", text: "Your verdict" }), verdicts,
        el("div", { class: "rv-label-row" }, [el("p", { class: "rv-label", text: "Tags" }), data.myTags.length ? el("button", { type: "button", class: "link-btn small", text: managing ? "Done" : "Edit tags", onclick: function () { drawer.classList.toggle("managing"); paint(); } }) : null]),
        tags,
        body,
        el("div", { class: "card-actions" }, [el("span", { class: "muted small", text: "The student sees this on the document and the project." }), el("span", { class: "spacer" }), send]),
      ]);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        send.disabled = true;
        K.api("/api/documents/" + encodeURIComponent(docId) + "/reviews", { method: "POST", body: draft }).then(function () {
          draft = { verdict: "comment", tags: [], body: "" };
          K.toast("Review posted");
          return refresh();
        }).catch(function (err) { K.toast(err.message); send.disabled = false; });
      });
      return form;
    }

    function paint() {
      if (!drawer || !data) return;
      var keepScroll = drawer.querySelector(".rv-scroll") ? drawer.querySelector(".rv-scroll").scrollTop : 0;
      var list = data.reviews.length ? data.reviews.map(function (r) {
        return reviewCard(r, {
          me: me,
          onResolve: function (rev, value) { K.api("/api/reviews/" + rev.id, { method: "PATCH", body: { resolved: value } }).then(refresh).catch(function (e) { K.toast(e.message); }); },
          onDelete: function (rev) { K.api("/api/reviews/" + rev.id, { method: "DELETE" }).then(function () { K.toast("Review deleted"); return refresh(); }).catch(function (e) { K.toast(e.message); }); },
        });
      }) : [el("p", { class: "muted small rv-empty", text: data.canReview ? "No reviews yet. Yours will be the first." : "No reviews yet. When your supervisor reviews this document, it shows up here." })];
      drawer.replaceChildren(
        el("div", { class: "rv-head" }, [el("span", { class: "rv-head-icon", html: K.icon("review") }), el("b", { text: "Reviews" }), el("span", { class: "spacer" }), el("button", { type: "button", class: "icon-btn", "aria-label": "Close reviews", html: K.icon("x"), onclick: close })]),
        el("div", { class: "rv-scroll" }, [data.canReview ? composer() : null, el("p", { class: "rv-label", text: data.reviews.length ? "History" : "" })].concat(list)),
      );
      drawer.querySelector(".rv-scroll").scrollTop = keepScroll;
    }

    btn.addEventListener("click", openDrawer);
    refresh().then(function () {
      if (new URLSearchParams(location.search).get("reviews") === "1" && !btn.hidden) openDrawer();
    }).catch(function () {});
  }

  // ---------- the project overview card ----------
  function card(projectId) {
    var section = el("section", { class: "pw-card rv-project", hidden: true });
    Promise.all([K.api("/api/projects/" + encodeURIComponent(projectId) + "/reviews"), K.user]).then(function (r) {
      var data = r[0], me = r[1];
      if (!data.reviews.length && !data.supervisor) return;
      var open = data.reviews.filter(function (x) { return !x.resolvedAt; });
      var shown = data.reviews.slice(0, 5);
      section.hidden = false;
      section.replaceChildren(
        el("div", { class: "pw-card-head" }, [el("h2", { text: "Supervisor reviews" }), el("span", { class: "muted small", text: open.length ? open.length + " open" : "All resolved" })]),
        shown.length ? el("div", { class: "rv-list" }, shown.map(function (x) {
          return reviewCard(x, { me: me, showDoc: true, onResolve: function (rev, value) { K.api("/api/reviews/" + rev.id, { method: "PATCH", body: { resolved: value } }).then(function () { section.replaceWith(card(projectId)); }).catch(function (e) { K.toast(e.message); }); } });
        })) : el("p", { class: "muted small pw-empty", text: "Open any document in this project and choose Reviews to give feedback." }),
      );
      fillDocLinks(section, shown);
    }).catch(function () {});
    return section;
  }

  window.KowariReviews = { card: card, reviewCard: reviewCard };
  if (document.querySelector("[data-reviews]")) mountDocument();
})();
