// Ideas: chat with the Idea Coach, let the research agent find evidence-backed ideas, choose one and
// turn it into a project. The page is a list of chats, the conversation, and an ideas board.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var chatList = document.querySelector(".chat-list");
  var main = document.querySelector(".ideas-main");
  var side = document.querySelector(".ideas-side");

  var TRACKS = {
    applied: { label: "Applied", hint: "Build something that works for real users" },
    entrepreneurship: { label: "Entrepreneurship", hint: "Start a venture: customers, value, business model" },
    thesis: { label: "Thesis", hint: "Answer a research question with new knowledge" },
  };
  var DIMENSIONS = { interests: "Interests", motivation: "Why it matters to you", domain: "Setting and users", track: "Track", skills: "Skills", constraints: "Time and resources", goals: "Goals", avoid: "What to avoid" };
  var STEPS = [
    ["plan", "Planning the search"], ["search", "Searching six scholarly sources"], ["screen", "Screening papers"], ["read", "Reading conclusions and future work"],
    ["gaps", "Finding gaps and checking they're still open"], ["ideas", "Designing ideas"],
  ];

  var state = { chats: [], profile: null, chat: null, messages: [], ideas: [], busy: false, filter: "all", researching: false };

  // ---------- helpers ----------
  function when(ms) {
    var mins = Math.round((Date.now() - ms) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + " h ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  // A small, safe subset of markdown: paragraphs, line breaks, **bold**, *italic*, "- " lists
  function md(text) {
    var blocks = escapeHtml(text || "").split(/\n{2,}/);
    return blocks.map(function (b) {
      var lines = b.split("\n");
      if (lines.every(function (l) { return /^\s*[-•*]\s+/.test(l); })) {
        return "<ul>" + lines.map(function (l) { return "<li>" + inline(l.replace(/^\s*[-•*]\s+/, "")) + "</li>"; }).join("") + "</ul>";
      }
      return "<p>" + lines.map(inline).join("<br>") + "</p>";
    }).join("");
  }
  function inline(s) {
    return s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, "$1<em>$2</em>");
  }
  function statusLabel(c) {
    return { interview: "Talking", researching: "Researching…", ideas: (c.ideaCount || "") + " ideas", committed: "Project" }[c.status] || c.status;
  }
  // ---------- country figures for indicator datasets (World Bank, IMF World Economic Outlook) ----------
  var hasFigures = function (d) { return d.series || /^(worldbank:|imf:WEO\/)/.test(d.id || ""); };
  var areaPromise = null;
  // The student's country (from their school), or the world
  function myArea() {
    return areaPromise || (areaPromise = Promise.all([K.user, K.api("/api/datasets/areas")]).then(function (r) {
      var u = r[0];
      var mine = u && u.country && r[1].areas.filter(function (a) { return a.iso2 === u.country && !a.aggregate; })[0];
      return mine ? { id: mine.id, name: mine.name } : { id: "WLD", name: "World" };
    }).catch(function () { return { id: "WLD", name: "World" }; }));
  }
  function figures(d) {
    var box = el("div", { class: "idea-figures" }, [el("span", { class: "muted small", text: "Loading figures…" })]);
    var series = function (area) { return K.api("/api/datasets/series?id=" + encodeURIComponent(d.id) + "&area=" + area.id).then(function (r) { return { area: area, points: r.points }; }); };
    myArea().then(function (area) {
      return series(area).then(function (res) { return res.points.length || area.id === "WLD" ? res : series({ id: "WLD", name: "World" }); });
    }).then(function (res) {
      var pts = res.points.slice(-15);
      if (!pts.length) { box.remove(); return; }
      var last = pts[pts.length - 1];
      var past = pts.filter(function (p) { return p[0] <= last[0] - 10; }).pop() || pts[0];
      var fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: Math.abs(last[1]) >= 100 ? 0 : 1, notation: Math.abs(last[1]) >= 1e6 ? "compact" : "standard" });
      var change = past !== last ? (last[1] >= past[1] ? "up from " : "down from ") + fmt.format(past[1]) + " in " + past[0] : "";
      box.replaceChildren(
        sparkline(pts, res.area.name + ", " + pts[0][0] + " to " + last[0]),
        el("div", { class: "idea-figures-text" }, [
          el("b", { text: res.area.name + ": " + fmt.format(last[1]) + (d.unit && !/^(units?|number)$/i.test(d.unit) ? " " + d.unit : "") + " in " + last[0] }),
          el("span", { class: "muted small", text: change }),
        ]),
      );
    }).catch(function () { box.remove(); });
    return box;
  }
  // A small line of yearly values; the full chart is on the dataset's page
  function sparkline(points, label) {
    var W = 120, H = 36, P = 3;
    var xs = points.map(function (p) { return p[0]; }), ys = points.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var X = function (x) { return P + (x1 === x0 ? (W - 2 * P) / 2 : ((x - x0) / (x1 - x0)) * (W - 2 * P)); };
    var Y = function (y) { return H - P - (y1 === y0 ? (H - 2 * P) / 2 : ((y - y0) / (y1 - y0)) * (H - 2 * P)); };
    var d = points.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" ");
    var last = points[points.length - 1];
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "idea-spark");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
    svg.innerHTML = '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="' + X(last[0]).toFixed(1) + '" cy="' + Y(last[1]).toFixed(1) + '" r="3" fill="currentColor"/>';
    return svg;
  }

  // Projects people already built on GitHub that are close to the idea: to learn from, build on or beat
  var RELATION = { builds_on: "Builds on it", similar: "Similar", reuse: "Reuse a part" };
  function builtBefore(idea) {
    var work = (idea.prior_work || []).filter(function (w) { return w.url; });
    if (!work.length) return null;
    return el("section", { class: "idea-section" }, [
      el("h4", { class: "brand-title" }, [el("span", { html: K.brand("github", 16) }), "Built before on GitHub"]),
      el("p", { class: "muted small", text: "Projects close to this idea. Look at what they do, how far they got, and what your project adds." }),
      el("ul", { class: "repo-list" }, work.map(function (w) {
        var updated = w.pushedAt ? new Date(w.pushedAt).getFullYear() : null;
        return el("li", { class: "repo-item" }, [
          el("div", { class: "repo-head" }, [
            el("a", { href: w.url, target: "_blank", rel: "noopener noreferrer", class: "repo-name", text: w.id }),
            el("span", { class: "repo-rel rel-" + (w.relation || "similar"), text: RELATION[w.relation] || "Similar" }),
          ]),
          w.description ? el("p", { class: "small", text: w.description }) : null,
          el("div", { class: "repo-meta muted small" }, [
            el("span", { html: K.icon("star") + (w.stars || 0) }),
            w.language ? el("span", { text: w.language }) : null,
            updated ? el("span", { text: "Updated " + updated }) : null,
            w.license ? el("span", { text: w.license }) : null,
          ].filter(Boolean)),
          w.how ? el("p", { class: "small repo-how", text: w.how }) : null,
        ].filter(Boolean));
      })),
    ]);
  }

  function trackBadge(track) {
    return el("span", { class: "track-badge t-" + track, text: TRACKS[track] ? TRACKS[track].label : track });
  }
  function dots(n, label) {
    var wrap = el("span", { class: "dots", title: label + ": " + n + " of 5", "aria-label": label + ": " + n + " of 5" });
    for (var i = 1; i <= 5; i++) wrap.append(el("i", { class: i <= n ? "on" : "" }));
    return wrap;
  }

  // ---------- chat list ----------
  function renderChatList() {
    chatList.replaceChildren();
    if (!state.chats.length) {
      chatList.append(el("p", { class: "muted small chat-empty", text: "Your idea chats will appear here." }));
      return;
    }
    state.chats.forEach(function (c) {
      var a = el("a", { class: "chat-item" + (state.chat && state.chat.id === c.id ? " active" : ""), href: "/ideas?chat=" + encodeURIComponent(c.id) }, [
        el("span", { class: "chat-item-title", text: c.title }),
        el("span", { class: "chat-item-meta" }, [el("span", { class: "status-dot s-" + c.status }), statusLabel(c) + " · " + when(c.updatedAt)]),
      ]);
      a.addEventListener("click", function (e) { e.preventDefault(); openChat(c.id); });
      chatList.append(a);
    });
  }

  async function loadChats() {
    var data = await K.api("/api/ideas");
    state.chats = data.chats;
    state.profile = data.profile;
    renderChatList();
  }

  // ---------- start screen ----------
  function renderStart() {
    state.chat = null;
    side.hidden = true;
    history.replaceState(null, "", "/ideas");
    renderChatList();
    var mode = "find";
    var track = null;
    var p = state.profile || {};
    var modeCards = el("div", { class: "mode-cards", role: "radiogroup", "aria-label": "How can the coach help?" });
    var start = el("button", { class: "btn btn-primary start-btn", type: "button", text: "Start" });
    function drawModes() {
      modeCards.replaceChildren(
        modeCard("find", "Help me find an idea", "We'll talk about what you care about, then I'll search the literature for open problems and bring you 10 evidence-backed ideas.", "spark"),
        modeCard("have", "I already have an idea", "Tell me your idea; I'll ask the hard questions, find related work and gaps, and suggest stronger directions.", "bulb")
      );
    }
    function modeCard(value, title, text, icon) {
      var b = el("button", { type: "button", role: "radio", "aria-checked": String(mode === value), class: "mode-card" + (mode === value ? " on" : "") }, [
        el("span", { class: "mode-icon", html: K.icon(icon) }), el("b", { text: title }), el("span", { class: "muted", text: text }),
      ]);
      b.addEventListener("click", function () { mode = value; drawModes(); });
      return b;
    }
    drawModes();
    // One project, one track
    var trackRow = el("div", { class: "track-picks", role: "radiogroup", "aria-label": "Project track" }, Object.keys(TRACKS).map(function (t) {
      var b = el("button", { type: "button", class: "track-pick", role: "radio", "aria-checked": "false", "data-track": t }, [el("b", { text: TRACKS[t].label }), el("span", { text: TRACKS[t].hint })]);
      b.addEventListener("click", function () {
        track = t;
        trackRow.querySelectorAll(".track-pick").forEach(function (other) {
          var on = other.getAttribute("data-track") === t;
          other.setAttribute("aria-checked", String(on));
          other.classList.toggle("on", on);
        });
        start.disabled = false;
        start.textContent = "Start";
      });
      return b;
    }));
    start.disabled = true;
    start.textContent = "Choose a track to start";
    start.addEventListener("click", async function () {
      start.disabled = true;
      start.textContent = "Starting…";
      try {
        var data = await K.api("/api/ideas", { method: "POST", body: { mode: mode, track: track } });
        await loadChats();
        showChat(data);
      } catch (err) {
        K.toast(err.message);
        start.disabled = false;
        start.textContent = "Start";
      }
    });
    var interests = (p.interests || []).slice(0, 5);
    main.replaceChildren(el("div", { class: "ideas-start" }, [
      el("div", { class: "start-head" }, [
        el("span", { class: "start-badge", html: K.icon("spark") + "Idea Coach" }),
        el("h1", { text: "Let's find a project worth your year" }),
        el("p", { class: "muted", text: "A short conversation, then an agent reads the latest research for open problems that fit you, and brings back 10 ideas you can defend to your supervisor." }),
      ]),
      modeCards,
      el("p", { class: "field-label", text: "Which kind of project is it? Pick one." }),
      trackRow,
      interests.length ? el("p", { class: "muted small start-profile" }, ["From your profile: ", el("b", { text: interests.join(", ") }), p.school ? " · " + p.school.name : "", ". The coach will check these with you."]) : null,
      start,
      el("ol", { class: "how-steps" }, [
        el("li", {}, [el("b", { text: "Talk." }), " A few sharp questions about you, your context and constraints."]),
        el("li", {}, [el("b", { text: "Research." }), " Searches OpenAlex, Semantic Scholar, arXiv, Crossref, Europe PMC and CORE; reads conclusions and future work; checks each gap is still open."]),
        el("li", {}, [el("b", { text: "Choose." }), " 10 ideas for your track, each citing its papers. Discuss, refine, then make one your project."]),
      ]),
    ]));
  }

  // ---------- chat view ----------
  async function openChat(id) {
    try {
      var data = await K.api("/api/ideas/" + encodeURIComponent(id));
      showChat(data);
    } catch (err) {
      K.toast(err.message);
      renderStart();
    }
  }

  function showChat(data) {
    state.chat = data.chat;
    state.messages = data.messages;
    state.ideas = data.ideas || [];
    history.replaceState(null, "", "/ideas?chat=" + encodeURIComponent(data.chat.id));
    renderChatList();
    renderChat();
    renderSide();
  }

  function latestBatch() {
    return state.ideas.reduce(function (m, i) { return Math.max(m, i.batch); }, 0);
  }

  function renderChat() {
    var c = state.chat;
    var head = el("header", { class: "chat-head" }, [
      el("div", { class: "chat-title" }, [el("b", { text: c.title }), el("span", { class: "muted small", text: c.mode === "have" ? "Shaping your idea" : "Finding an idea" })]),
      el("div", { class: "chat-tracks", role: "radiogroup", "aria-label": "Project track" }, Object.keys(TRACKS).map(function (t) {
        var on = c.tracks[0] === t;
        var b = el("button", { type: "button", role: "radio", class: "track-chip" + (on ? " on" : ""), "aria-checked": String(on), title: on ? TRACKS[t].hint : "Switch this chat to " + TRACKS[t].label, text: TRACKS[t].label });
        b.addEventListener("click", async function () {
          if (on || state.busy) return;
          try {
            await K.api("/api/ideas/" + encodeURIComponent(c.id), { method: "PATCH", body: { track: t } });
            c.tracks = [t];
            K.toast("Next ideas will be " + TRACKS[t].label + " projects");
            renderChat();
          } catch (err) { K.toast(err.message); }
        });
        return b;
      })),
      el("button", { class: "icon-btn", type: "button", "aria-label": "Delete this chat", title: "Delete this chat", html: K.icon("trash"), onclick: confirmDelete }),
    ]);
    var thread = el("div", { class: "thread", role: "log", "aria-live": "polite" });
    state.messages.forEach(function (m, i) { thread.append(renderMessage(m, i === state.messages.length - 1)); });
    if (c.researchError && c.status !== "researching") thread.append(el("div", { class: "notice warn", text: c.researchError }));
    var composer = renderComposer();
    main.replaceChildren(head, thread, composer);
    requestAnimationFrame(function () { thread.scrollTop = thread.scrollHeight; });
    if (c.status === "researching" && !state.researching) {
      thread.append(el("div", { class: "notice", text: "A search is running in another tab or was interrupted. Refresh in a minute to see the results." }));
    }
  }

  function renderMessage(m, isLast) {
    if (m.role === "research") return renderResearchCard(m);
    var mine = m.role === "user";
    var bubble = el("div", { class: "msg " + (mine ? "msg-user" : "msg-coach") });
    if (!mine) bubble.append(el("span", { class: "coach-avatar", html: K.icon("spark"), "aria-hidden": "true" }));
    var body = el("div", { class: "msg-body" });
    body.innerHTML = mine ? "<p>" + escapeHtml(m.content).replace(/\n/g, "<br>") + "</p>" : md(m.content);
    bubble.append(body);
    var d = m.data || {};
    if (!mine && d.committed) {
      body.append(el("div", { class: "card-actions" }, [
        el("a", { class: "btn btn-primary btn-sm", href: "/project?id=" + encodeURIComponent(d.committed.projectId), text: "Open project" }),
        el("a", { class: "btn btn-ghost btn-sm", href: "/doc?id=" + encodeURIComponent(d.committed.documentId), text: "Open proposal" }),
      ]));
    }
    if (!mine && isLast && !state.busy) {
      var extras = el("div", { class: "msg-extras" });
      (d.quickReplies || []).forEach(function (q) {
        extras.append(el("button", { type: "button", class: "chip quick", text: q, onclick: function () { send(q); } }));
      });
      (d.actions || []).forEach(function (a) {
        if (a.type === "make_project") {
          var idea = state.ideas.find(function (i) { return i.id === a.ideaId; });
          if (idea) extras.append(el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Make “" + idea.title + "” my project", onclick: function () { confirmCommit(idea); } }));
        } else if (a.type === "more_ideas") extras.append(el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "More ideas like these", onclick: function () { askFeedback("more"); } }));
        else if (a.type === "new_search") extras.append(el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Search a new direction", onclick: function () { askFeedback("search"); } }));
      });
      if (extras.childNodes.length) body.append(extras);
    }
    return bubble;
  }

  function renderResearchCard(m) {
    var d = m.data || {};
    var stats = d.stats || {};
    var card = el("div", { class: "research-card" });
    card.append(el("div", { class: "research-head" }, [el("span", { class: "research-icon", html: K.icon(d.kind === "more" ? "spark" : "search") }), el("b", { text: m.content })]));
    if (d.kind !== "more") {
      card.append(el("div", { class: "research-stats" }, [
        stat(stats.searches, "searches"), stat(stats.found, "papers found"), stat(stats.read, "read closely"), stat(stats.fullText, "in full text"), stat((d.gaps || []).length, "gaps"),
      ]));
    }
    if (d.papers && d.papers.length) {
      var readCount = d.papers.filter(function (p) { return p.read; }).length;
      card.append(el("details", { class: "research-more" }, [
        el("summary", { text: "Papers kept (" + d.papers.length + (readCount ? ", " + readCount + " read closely" : "") + ")" }),
        el("ol", { class: "paper-list" }, d.papers.slice(0, 80).map(function (p) {
          return el("li", {}, [
            el("a", { href: "/paper?id=" + encodeURIComponent(p.id), target: "_blank", rel: "noopener", text: p.title }),
            el("span", { class: "muted small", text: [p.authors && p.authors.length ? p.authors[0] + (p.authors.length > 1 ? " et al." : "") : null, p.year, p.venue].filter(Boolean).join(" · ") }),
            el("span", { class: "paper-tags" }, [
              p.cited ? el("span", { class: "ptag used", text: "Behind " + p.cited + " idea" + (p.cited === 1 ? "" : "s") }) : null,
              p.read ? el("span", { class: "ptag", text: "Read: " + (p.source || "abstract") }) : null,
            ]),
          ]);
        })),
      ]));
    }
    if (d.gaps && d.gaps.length) {
      card.append(el("details", { class: "research-more" }, [el("summary", { text: "Gaps found (" + d.gaps.length + ")" }), el("ol", { class: "gap-list" }, d.gaps.map(function (g) {
        return el("li", {}, [el("span", { class: "gap-type", text: (g.type || "").replace(/_/g, " ") }), g.statement]);
      }))]));
    }
    if (d.log && d.log.length) {
      card.append(el("details", { class: "research-more" }, [el("summary", { text: "What the agent did" }), el("ul", { class: "log-list" }, d.log.filter(function (l) { return l.type === "log"; }).map(function (l) {
        return el("li", { class: "log-" + (l.icon || "") }, [l.text]);
      }))]));
    }
    return card;
  }
  function stat(n, label) {
    return el("span", { class: "rstat" }, [el("b", { text: String(n == null ? "–" : n) }), label]);
  }

  function renderComposer() {
    var c = state.chat;
    var last = state.messages[state.messages.length - 1];
    var ready = last && last.data && last.data.ready;
    var readiness = (last && last.data && last.data.readiness) || 0;
    var userTurns = state.messages.filter(function (m) { return m.role === "user"; }).length;
    var input = el("textarea", { rows: "1", placeholder: c.status === "ideas" || c.status === "committed" ? "Ask about the ideas, or tell me what's missing…" : "Type your answer…", "aria-label": "Message the Idea Coach", maxlength: "4000" });
    var sendBtn = el("button", { class: "btn btn-primary send-btn", type: "submit", "aria-label": "Send", html: K.icon("arrow") });
    var micBtn = el("button", { class: "mic-btn", type: "button", "aria-label": "Speak instead of typing", title: "Speak instead of typing", html: MIC_ICON });
    var form = el("form", { class: "composer" }, [input, micBtn, sendBtn]);
    micBtn.addEventListener("click", function () { recordVoice(form); });
    input.addEventListener("input", function () { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener("submit", function (e) { e.preventDefault(); var v = input.value.trim(); if (v) { input.value = ""; send(v); } });
    var bar = el("div", { class: "composer-bar" });
    if (c.status === "interview") {
      bar.append(el("div", { class: "readiness", title: "How much the coach knows about what you need" }, [
        el("span", { class: "muted small", text: "What I know about you" }),
        el("span", { class: "meter" }, [el("i", { style: "width:" + Math.max(6, readiness) + "%" })]),
        el("b", { class: "small", text: readiness + "%" }),
      ]));
      var find = el("button", { type: "button", class: "btn " + (ready ? "btn-primary pulse" : "btn-ghost") + " btn-sm", html: K.icon("search") + (ready ? "Find ideas" : "Find ideas now"), disabled: userTurns < 1 || state.busy ? "disabled" : null });
      find.addEventListener("click", function () { research("search", ""); });
      bar.append(find);
    } else if (c.status === "ideas" || c.status === "committed") {
      bar.append(
        el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("spark") + "More ideas like these", onclick: function () { askFeedback("more"); }, disabled: state.busy ? "disabled" : null }),
        el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("search") + "Search a new direction", onclick: function () { askFeedback("search"); }, disabled: state.busy ? "disabled" : null })
      );
    }
    var wrap = el("div", { class: "composer-wrap" }, [bar, form]);
    if (state.busy || c.status === "researching") { input.disabled = true; sendBtn.disabled = true; micBtn.disabled = true; }
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder)) micBtn.hidden = true;
    setTimeout(function () { if (!input.disabled && window.innerWidth > 860) input.focus({ preventScroll: true }); }, 0);
    return wrap;
  }

  // ---------- voice ----------
  var MIC_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/></svg>';
  var MAX_SECONDS = 180;

  // Record, show a live level meter, then transcribe (Whisper on Workers AI) into the message box,
  // where the student can check and edit it before sending
  async function recordVoice(form) {
    if (state.busy) return;
    var draft = (form.querySelector("textarea") || {}).value || "";
    var stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      K.toast(err && err.name === "NotAllowedError" ? "Allow microphone access in your browser to speak your answers." : "No microphone found. You can type instead.");
      return;
    }
    var type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(function (t) { return MediaRecorder.isTypeSupported(t); }) || "";
    var recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    var chunks = [];
    var cancelled = false;
    recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };

    // Live level meter
    var audio = new (window.AudioContext || window.webkitAudioContext)();
    var analyser = audio.createAnalyser();
    analyser.fftSize = 256;
    audio.createMediaStreamSource(stream).connect(analyser);
    var levels = new Uint8Array(analyser.frequencyBinCount);
    var bars = Array.from({ length: 24 }, function () { return el("i"); });
    var timer = el("span", { class: "rec-time", text: "0:00" });
    var stopBtn = el("button", { type: "button", class: "btn btn-primary send-btn", "aria-label": "Stop and turn into text", title: "Stop and turn into text", html: K.icon("check") });
    var cancelBtn = el("button", { type: "button", class: "icon-btn", "aria-label": "Cancel recording", title: "Cancel", html: K.icon("x") });
    var bar = el("div", { class: "composer recording", role: "status", "aria-live": "polite" }, [
      el("span", { class: "rec-dot", "aria-hidden": "true" }), el("span", { class: "rec-label", text: "Listening…" }), el("span", { class: "rec-meter", "aria-hidden": "true" }, bars), timer, cancelBtn, stopBtn,
    ]);
    form.replaceWith(bar);
    var started = Date.now();
    var frame;
    (function draw() {
      analyser.getByteFrequencyData(levels);
      var avg = levels.reduce(function (a, b) { return a + b; }, 0) / levels.length;
      bars.push(bars.shift());
      bars[bars.length - 1].style.height = Math.max(3, Math.min(26, avg / 3)) + "px";
      var meter = bar.querySelector(".rec-meter");
      if (meter) bars.forEach(function (b) { meter.append(b); });
      var secs = Math.floor((Date.now() - started) / 1000);
      timer.textContent = Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
      if (secs >= MAX_SECONDS) return stop();
      frame = requestAnimationFrame(draw);
    })();

    function cleanup() {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach(function (t) { t.stop(); });
      audio.close().catch(function () {});
      document.removeEventListener("keydown", onKey);
    }
    function stop() {
      if (recorder.state !== "inactive") recorder.stop();
    }
    function onKey(e) { if (e.key === "Escape") { cancelled = true; stop(); } }
    document.addEventListener("keydown", onKey);
    cancelBtn.addEventListener("click", function () { cancelled = true; stop(); });
    stopBtn.addEventListener("click", stop);

    recorder.onstop = async function () {
      cleanup();
      if (cancelled || !chunks.length) {
        renderChat();
        var keep = document.querySelector(".composer textarea");
        if (keep && draft) keep.value = draft;
        return;
      }
      bar.replaceChildren(el("span", { class: "typing-dots" }, [el("i"), el("i"), el("i")]), el("span", { class: "rec-label", text: "Turning your voice into text…" }));
      try {
        var blob = new Blob(chunks, { type: (recorder.mimeType || type || "audio/webm").split(";")[0] });
        var res = await fetch("/api/voice/transcribe?chat=" + encodeURIComponent(state.chat.id), { method: "POST", credentials: "same-origin", headers: { "Content-Type": blob.type }, body: blob });
        var body = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(body.error || "Couldn't understand the recording.");
        renderChat();
        var box = document.querySelector(".composer textarea");
        if (box) {
          box.value = (draft.trim() ? draft.trim() + " " : "") + body.text;
          box.style.height = "auto";
          box.style.height = Math.min(box.scrollHeight, 180) + "px";
          box.focus();
          box.setSelectionRange(box.value.length, box.value.length);
          box.classList.add("from-voice");
          setTimeout(function () { box.classList.remove("from-voice"); }, 1600);
          K.toast("Check what I heard, edit if needed, then press Send");
        }
      } catch (err) {
        K.toast(err.message);
        renderChat();
        var back = document.querySelector(".composer textarea");
        if (back && draft) back.value = draft;
      }
    };
    recorder.start(1000);
  }

  async function send(text, focusIdeaId) {
    if (state.busy) return;
    state.busy = true;
    var optimistic = { role: "user", content: text, id: "tmp" };
    state.messages.push(optimistic);
    renderChat();
    var thread = main.querySelector(".thread");
    var typing = el("div", { class: "msg msg-coach typing" }, [el("span", { class: "coach-avatar", html: K.icon("spark") }), el("div", { class: "msg-body" }, [el("span", { class: "typing-dots" }, [el("i"), el("i"), el("i")])])]);
    thread.append(typing);
    thread.scrollTop = thread.scrollHeight;
    try {
      var res = await K.api("/api/ideas/" + encodeURIComponent(state.chat.id) + "/message", { method: "POST", body: { text: text, focusIdeaId: focusIdeaId || null } });
      state.messages.pop();
      state.messages.push(res.userMessage, res.reply);
      state.chat = res.chat;
      var item = state.chats.find(function (c) { return c.id === res.chat.id; });
      if (item) { item.title = res.chat.title; item.updatedAt = Date.now(); }
    } catch (err) {
      state.messages.pop();
      K.toast(err.message);
    }
    state.busy = false;
    renderChatList();
    renderChat();
    renderSide();
  }

  // ---------- research (streamed) ----------
  function askFeedback(kind) {
    var overlay = el("div", { class: "modal-backdrop" });
    var area = el("textarea", { rows: "4", placeholder: kind === "more" ? "e.g. More ideas around offline tools; fewer that need hardware; something I could test at my old secondary school" : "e.g. Let's look at fintech for market traders instead, and keep it doable in 4 months", maxlength: "1500" });
    var close = function () { overlay.remove(); };
    overlay.append(el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": kind === "more" ? "More ideas like these" : "Search a new direction" }, [
      el("div", { class: "modal-head" }, [el("div", {}, [
        el("h2", { text: kind === "more" ? "More ideas like these" : "Search a new direction" }),
        el("p", { class: "muted", text: kind === "more" ? "I'll write a fresh set from the same research. What should change?" : "I'll run a new literature search. What direction should it take?" }),
      ]), el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
      el("label", { class: "field" }, [el("span", { class: "input textarea" }, [area])]),
      el("div", { class: "card-actions" }, [
        el("button", { class: "btn btn-primary", type: "button", text: kind === "more" ? "Write new ideas" : "Search", onclick: function () { close(); research(kind, area.value.trim()); } }),
        el("button", { class: "btn btn-ghost", type: "button", text: "Cancel", onclick: close }),
      ]),
    ]));
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.body.append(overlay);
    area.focus();
  }

  async function research(kind, feedback) {
    if (state.busy) return;
    state.busy = true;
    state.researching = true;
    state.chat.status = "researching";
    renderChat();
    var thread = main.querySelector(".thread");
    var progress = el("div", { class: "progress-card" });
    var stepsEl = el("ol", { class: "progress-steps" });
    var visibleSteps = kind === "more" ? [["ideas", "Writing new ideas from the same research"]] : STEPS;
    visibleSteps.forEach(function (s) { stepsEl.append(el("li", { "data-step": s[0] }, [el("span", { class: "step-dot" }), el("span", { class: "step-label", text: s[1] })])); });
    var activityEl = el("p", { class: "activity", "aria-live": "polite" });
    var logEl = el("ul", { class: "progress-log" });
    var timer = el("span", { class: "muted small", text: "0:00" });
    progress.append(el("div", { class: "progress-head" }, [el("span", { class: "research-icon spin", html: K.icon("search") }), el("b", { text: kind === "more" ? "Writing new ideas" : "Researching ideas for you" }), timer]), stepsEl, activityEl, logEl,
      el("p", { class: "muted small", text: kind === "more" ? "Usually under a minute." : "This takes 1–3 minutes: it really reads the papers. You can watch, or come back to this chat later." }));
    thread.append(progress);
    thread.scrollTop = thread.scrollHeight;
    var started = Date.now();
    var tick = setInterval(function () {
      var s = Math.floor((Date.now() - started) / 1000);
      timer.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }, 1000);
    function markStep(step) {
      var found = false;
      stepsEl.querySelectorAll("li").forEach(function (li) {
        if (li.getAttribute("data-step") === step) { li.className = "active"; found = true; }
        else if (!found) li.className = "done";
      });
      if (step === "done") stepsEl.querySelectorAll("li").forEach(function (li) { li.className = "done"; });
    }
    var ACTIVITY = {
      search: function (t) { return "Searching “" + t + "”"; },
      read: function (t) { return "Reading “" + t + "”"; },
      check: function (t) { return "Checking whether “" + t + "” is already solved"; },
      screen: function (t) { return t; },
      write: function (t) { return "Writing an idea from: " + t; },
    };
    function showActivity(kind, text) {
      activityEl.textContent = (ACTIVITY[kind] || String)(text);
      activityEl.className = "activity shimmer a-" + kind;
    }
    function addLog(text, icon) {
      // Steps that check GitHub carry its logo
      var gh = icon === "github" || (icon === "code" && /github/i.test(text));
      logEl.append(gh ? el("li", { class: "log-brand" }, [el("span", { html: K.brand("github", 13) }), text]) : el("li", { class: "log-" + (icon || ""), text: text }));
      while (logEl.children.length > 7) logEl.firstChild.remove();
      thread.scrollTop = thread.scrollHeight;
    }
    var finished = null;
    var failure = null;
    try {
      var res = await fetch("/api/ideas/" + encodeURIComponent(state.chat.id) + "/research", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: kind, feedback: feedback }),
      });
      if (!res.ok) {
        var errBody = await res.json().catch(function () { return {}; });
        throw new Error(errBody.error || "The search couldn't start.");
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = "";
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        var parts = buffer.split("\n\n");
        buffer = parts.pop();
        parts.forEach(function (part) {
          var line = part.split("\n").find(function (l) { return l.indexOf("data: ") === 0; });
          if (!line) return;
          var ev;
          try { ev = JSON.parse(line.slice(6)); } catch (e) { return; }
          if (ev.type === "step") { markStep(ev.step); if (ev.step === "done") activityEl.textContent = ""; }
          else if (ev.type === "activity") showActivity(ev.kind, ev.text);
          else if (ev.type === "log") addLog(ev.text, ev.icon);
          else if (ev.type === "plan") {
            addLog("Search plan: " + ev.angles.map(function (a) { return a.query; }).slice(0, 4).join(" · ") + (ev.angles.length > 4 ? " …" : ""), "plan");
            if ((ev.github || []).length) addLog("Also checking GitHub for projects already built: " + ev.github.join(" · "), "code");
          }
          else if (ev.type === "gaps") addLog(ev.gaps.length + " gaps recorded", "gap");
          else if (ev.type === "done") finished = ev;
          else if (ev.type === "error") failure = ev.error;
        });
      }
    } catch (err) {
      failure = err.message;
    }
    clearInterval(tick);
    state.busy = false;
    state.researching = false;
    if (finished) {
      state.chat = finished.chat;
      state.messages = state.messages.concat(finished.messages);
      state.ideas = finished.ideas;
      state.filter = "all";
      await loadChats();
      renderChat();
      renderSide();
    } else {
      K.toast(failure || "The search stopped unexpectedly.");
      openChat(state.chat.id);
    }
  }

  // ---------- side panel: brief, then ideas ----------
  function renderSide() {
    if (!state.chat) { side.hidden = true; return; }
    side.hidden = false;
    var ideas = state.ideas.filter(function (i) { return i.status !== "dismissed"; });
    if (!ideas.length) return renderBrief();
    var latest = latestBatch();
    var kept = function (i) { return i.status === "liked" || i.status === "chosen"; };
    // The current set is the latest round plus anything saved; older rounds live under "Earlier"
    var current = ideas.filter(function (i) { return i.batch === latest || kept(i); });
    var earlier = ideas.filter(function (i) { return i.batch !== latest && !kept(i); });
    var tabs = el("div", { class: "idea-tabs", role: "tablist" });
    var groups = {
      all: current,
      applied: current.filter(function (i) { return i.track === "applied"; }),
      entrepreneurship: current.filter(function (i) { return i.track === "entrepreneurship"; }),
      thesis: current.filter(function (i) { return i.track === "thesis"; }),
      liked: ideas.filter(kept),
      earlier: earlier,
    };
    if (!groups[state.filter] || (!groups[state.filter].length && state.filter !== "all")) state.filter = "all";
    [["all", "All"], ["applied", "Applied"], ["entrepreneurship", "Entrepreneurship"], ["thesis", "Thesis"], ["liked", "Saved"], ["earlier", "Earlier"]].forEach(function (t) {
      var n = groups[t[0]].length;
      if (!n && t[0] !== "all") return;
      var b = el("button", { type: "button", role: "tab", "aria-selected": String(state.filter === t[0]), text: t[1] + " " + n });
      b.addEventListener("click", function () { state.filter = t[0]; renderSide(); });
      tabs.append(b);
    });
    var shown = groups[state.filter];
    var list = el("div", { class: "idea-list" }, shown.map(ideaCard));
    side.replaceChildren(
      el("div", { class: "side-head" }, [el("b", { text: "Ideas" }), el("span", { class: "muted small", text: state.filter === "earlier" ? "From earlier rounds of this chat" : "Each one cites the papers behind it" })]),
      tabs, list
    );
  }

  function ideaCard(idea) {
    var chosen = idea.status === "chosen";
    var card = el("article", { class: "idea-card" + (idea.status === "liked" ? " liked" : "") + (chosen ? " chosen" : "") });
    var like = el("button", { type: "button", class: "icon-btn", "aria-pressed": String(idea.status === "liked"), "aria-label": idea.status === "liked" ? "Unsave" : "Save", title: idea.status === "liked" ? "Saved" : "Save", html: K.icon("star") });
    like.addEventListener("click", function () { setStatus(idea, idea.status === "liked" ? "new" : "liked"); });
    var dismiss = el("button", { type: "button", class: "icon-btn", "aria-label": "Not for me", title: "Not for me", html: K.icon("x") });
    dismiss.addEventListener("click", function () { setStatus(idea, "dismissed"); });
    card.append(
      el("div", { class: "idea-top" }, [trackBadge(idea.track), idea.ethics && idea.ethics.review === "irb" ? el("span", { class: "irb-badge", title: "Involves people: needs ethics board (IRB) approval before data collection", text: "IRB review" }) : null, chosen ? el("span", { class: "chosen-badge", text: "Your project" }) : null, el("span", { class: "spacer" }), chosen ? null : like, chosen ? null : dismiss]),
      el("h3", { text: idea.title }),
      el("p", { class: "idea-one", text: idea.one_liner }),
      el("p", { class: "idea-gap" }, [el("b", { text: "Gap: " }), idea.gap]),
      el("div", { class: "idea-meta" }, [
        el("span", { class: "meta-item" }, ["Feasibility ", dots(idea.feasibility, "Feasibility")]),
        el("span", { class: "meta-item" }, ["Novelty ", dots(idea.novelty_score, "Novelty")]),
        el("span", { class: "meta-item muted", text: (idea.evidence || []).length + " papers" }),
      ]),
      el("div", { class: "card-actions" }, [
        el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Details", onclick: function () { showIdea(idea); } }),
        el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Discuss", onclick: function () { discuss(idea); } }),
        chosen && state.chat.projectId ? el("a", { class: "btn btn-primary btn-sm", href: "/project?id=" + encodeURIComponent(state.chat.projectId), text: "Open project" }) : null,
      ])
    );
    return card;
  }

  async function setStatus(idea, status) {
    try {
      await K.api("/api/ideas/" + encodeURIComponent(state.chat.id) + "/ideas/" + encodeURIComponent(idea.id), { method: "PATCH", body: { status: status } });
      idea.status = status;
      renderSide();
      if (status === "dismissed") K.toast("Hidden. The coach won't suggest it again.");
    } catch (err) { K.toast(err.message); }
  }

  function discuss(idea) {
    document.querySelector(".modal-backdrop") && document.querySelector(".modal-backdrop").remove();
    send("Let's dig into “" + idea.title + "”. What would worry you about it for me, and what should I find out first?", idea.id);
  }

  function section(title, content) {
    if (!content || (Array.isArray(content) && !content.length)) return null;
    return el("section", { class: "idea-section" }, [el("h4", { text: title }), Array.isArray(content) ? el("ul", {}, content.map(function (c) { return el("li", { text: c }); })) : el("p", { text: content })]);
  }

  function showIdea(idea) {
    var overlay = el("div", { class: "modal-backdrop" });
    var close = function () { overlay.remove(); };
    var td = idea.track_details || {};
    var tdLabels = { users: "Users", features: "Core features", evaluation: "How success is measured", customer: "Customer", value_proposition: "Value proposition", business_model: "Business model", market: "Market evidence", validation: "First validation experiment", research_questions: "Research questions", hypotheses: "Hypotheses", method: "Method", contribution: "Contribution" };
    var evidence = el("ol", { class: "evidence-list" }, (idea.evidence || []).map(function (e) {
      return el("li", {}, [
        el("a", { href: "/paper?id=" + encodeURIComponent(e.id), target: "_blank", rel: "noopener", text: e.title || e.id }),
        el("span", { class: "muted small", text: " " + [e.year, e.venue].filter(Boolean).join(" · ") }),
        el("p", { class: "small", text: e.how }),
      ]);
    }));
    var datasets = (idea.datasets || []).length ? el("ul", { class: "evidence-list" }, idea.datasets.map(function (d) {
      return el("li", {}, [
        el("a", { href: "/dataset?id=" + encodeURIComponent(d.id), target: "_blank", rel: "noopener", text: d.title || d.id }),
        el("span", { class: "muted small", text: " " + (d.source || "") }),
        el("p", { class: "small", text: d.why }),
        hasFigures(d) ? figures(d) : /^ghana:/.test(d.id || "") && K.papers ? K.papers.glimpse(d) : null,
      ]);
    })) : null;
    var chosen = idea.status === "chosen";
    overlay.append(el("div", { class: "modal idea-modal", role: "dialog", "aria-modal": "true", "aria-label": idea.title }, [
      el("div", { class: "modal-head" }, [el("div", {}, [el("div", { class: "idea-top" }, [trackBadge(idea.track), el("span", { class: "meta-item" }, ["Feasibility ", dots(idea.feasibility, "Feasibility")]), el("span", { class: "meta-item" }, ["Novelty ", dots(idea.novelty_score, "Novelty")])]), el("h2", { text: idea.title }), el("p", { class: "muted", text: idea.one_liner })]),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
      el("div", { class: "idea-detail" }, [
        section("The problem", idea.problem),
        section("The gap in the research", idea.gap),
        section("Approach", idea.approach),
        section("What's new", idea.novelty),
        el("div", { class: "idea-grid" }, Object.keys(tdLabels).filter(function (k) { return td[k]; }).map(function (k) { return section(tdLabels[k], td[k]); })),
        section("Why it fits you", idea.fit),
        el("section", { class: "idea-section" }, [el("h4", { text: "Evidence (" + (idea.evidence || []).length + " papers)" }), evidence]),
        datasets ? el("section", { class: "idea-section" }, [el("h4", { text: "Datasets" }), datasets]) : null,
        builtBefore(idea),
        section("First steps", idea.steps),
        section("Deliverables", idea.deliverables),
        section("Skills", idea.skills),
        section("Risks", idea.risks),
        section("Timeline", idea.timeline),
        idea.ethics ? el("section", { class: "idea-section ethics e-" + idea.ethics.review }, [
          el("h4", { text: idea.ethics.review === "irb" ? "Ethics: needs IRB approval" : "Ethics" }),
          idea.ethics.why ? el("p", { text: idea.ethics.why }) : null,
          idea.ethics.considerations && idea.ethics.considerations.length ? el("ul", {}, idea.ethics.considerations.map(function (c) { return el("li", { text: c }); })) : null,
          idea.ethics.review === "irb" ? el("p", { class: "small muted", text: "Approval usually takes a few weeks and must come before any data collection with people. If you make this your project, an “Ethics (IRB) approval” milestone is added near the start." }) : null,
        ]) : null,
        idea.questions && idea.questions.length ? el("section", { class: "idea-section questions" }, [el("h4", { text: "Answer these before you commit" }), el("ul", {}, idea.questions.map(function (q) { return el("li", { text: q }); }))]) : null,
      ]),
      el("div", { class: "card-actions modal-foot" }, [
        chosen ? el("a", { class: "btn btn-primary", href: "/project?id=" + encodeURIComponent(state.chat.projectId), text: "Open project" }) : el("button", { class: "btn btn-primary", type: "button", text: "Make this my project", onclick: function () { close(); confirmCommit(idea); } }),
        el("button", { class: "btn btn-ghost", type: "button", text: "Discuss with the coach", onclick: function () { close(); discuss(idea); } }),
      ]),
    ]));
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
    document.body.append(overlay);
  }

  function confirmCommit(idea) {
    var overlay = el("div", { class: "modal-backdrop" });
    var close = function () { overlay.remove(); };
    var go = el("button", { class: "btn btn-primary", type: "button", text: "Create my project" });
    go.addEventListener("click", async function () {
      go.disabled = true;
      go.textContent = "Setting up your project…";
      try {
        var res = await K.api("/api/ideas/" + encodeURIComponent(state.chat.id) + "/commit", { method: "POST", body: { ideaId: idea.id } });
        close();
        K.toast("Project created");
        await openChat(state.chat.id);
        await loadChats();
      } catch (err) {
        K.toast(err.message);
        go.disabled = false;
        go.textContent = "Create my project";
      }
    });
    overlay.append(el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": "Make this your project" }, [
      el("div", { class: "modal-head" }, [el("div", {}, [el("h2", { text: "Make “" + idea.title + "” your project?" }), el("p", { class: "muted", text: "I'll set up everything you need to start:" })]),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
      el("ul", { class: "commit-list" }, [
        el("li", {}, [el("b", { text: "A project" }), " with the idea, its gap and evidence, ready for teammates."]),
        el("li", {}, [el("b", { text: "A proposal document" }), " with your title and name on the cover and a first draft of Chapter 1 (" + ((state.profile && state.profile.school && /ashesi/i.test(state.profile.school.name)) ? "Ashesi template" : "proposal template") + ")."]),
        el("li", {}, [el("b", { text: "A collection" }), " of the " + (idea.evidence || []).length + " papers" + ((idea.datasets || []).length ? " and " + idea.datasets.length + " datasets" : "") + " behind it."]),
        el("li", {}, [el("b", { text: "Milestones" }), " from topic selection to final defense, spaced across your timeline" + (idea.ethics && idea.ethics.review === "irb" ? ", including ethics (IRB) approval early on." : ".")]),
      ]),
      el("div", { class: "card-actions" }, [go, el("button", { class: "btn btn-ghost", type: "button", text: "Not yet", onclick: close })]),
    ]));
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    document.body.append(overlay);
  }

  function renderBrief() {
    var b = state.chat.brief || {};
    var cov = state.chat.coverage || {};
    var rows = Object.keys(DIMENSIONS).map(function (k) {
      var n = cov[k] || 0;
      return el("li", { class: "cov-" + n }, [el("span", { class: "cov-dot" }), DIMENSIONS[k]]);
    });
    var facts = [];
    function fact(label, value) {
      if (!value || (Array.isArray(value) && !value.length)) return;
      facts.push(el("div", { class: "fact" }, [el("span", { class: "muted small", text: label }), el("span", { text: Array.isArray(value) ? value.join(", ") : value })]));
    }
    fact("Interests", b.interests);
    fact("Problems you've seen", b.problems_seen);
    fact("Setting", b.context);
    fact("Users", b.target_users);
    fact("Skills", b.skills);
    var c = b.constraints || {};
    fact("Time and team", [c.timeline_months ? c.timeline_months + " months" : "", c.team_size ? "team of " + c.team_size : ""].filter(Boolean).join(", "));
    fact("Goals", b.goals);
    fact("Avoid", b.avoid);
    if (b.existing_idea && b.existing_idea.summary) fact("Your idea", b.existing_idea.summary);
    side.replaceChildren(
      el("div", { class: "side-head" }, [el("b", { text: "What I know so far" }), el("span", { class: "muted small", text: "Updated as we talk" })]),
      b.summary ? el("p", { class: "brief-summary", text: b.summary }) : null,
      el("ul", { class: "coverage" }, rows),
      facts.length ? el("div", { class: "facts" }, facts) : null
    );
  }

  function confirmDelete() {
    var bar = el("div", { class: "confirm-bar" }, [
      el("span", { text: "Delete this chat and its ideas? Projects made from it stay." }),
      el("button", { class: "btn btn-sm danger-solid", type: "button", text: "Delete", onclick: async function () {
        try {
          await K.api("/api/ideas/" + encodeURIComponent(state.chat.id), { method: "DELETE" });
          await loadChats();
          renderStart();
        } catch (err) { K.toast(err.message); }
      } }),
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: function () { bar.remove(); } }),
    ]);
    main.querySelector(".chat-head").after(bar);
  }

  document.querySelector("[data-new-chat]").addEventListener("click", renderStart);

  loadChats().then(function () {
    var id = new URLSearchParams(location.search).get("chat");
    if (id) openChat(id); else renderStart();
  }).catch(function (err) {
    main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load Ideas" }), err.message]));
  });
})();
