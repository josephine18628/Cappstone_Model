// Agents page: pick an assistant (Claude, ChatGPT, Claude Code, Cursor, VS Code, others) and follow a guided,
// step-by-step setup. The last step waits until Kowari actually sees the agent connect, then celebrates.
// Below: connected apps, personal access tokens, and what agents did recently.
(function () {
  var K = window.Kowari;
  var el = K.el;
  var root = document.querySelector("[data-agents]");
  if (!root) return;
  var MCP = location.origin + "/mcp";
  var data = null;
  var freshToken = null; // shown once, right after it's created
  var selected = null; // the assistant picked in the card

  function ago(ms) {
    if (!ms) return "never";
    var s = (Date.now() - ms) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function copyButton(text, label) {
    var b = el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("copy") + (label || "Copy") });
    b.addEventListener("click", function () {
      navigator.clipboard.writeText(typeof text === "function" ? text() : text).then(function () {
        b.innerHTML = K.icon("check") + "Copied";
        setTimeout(function () { b.innerHTML = K.icon("copy") + (label || "Copy"); }, 1600);
      });
    });
    return b;
  }
  function codeBlock(text) {
    return el("div", { class: "code-row" }, [el("pre", {}, [el("code", { text: text })]), copyButton(text)]);
  }
  var tokenOr = function () { return freshToken || "YOUR_TOKEN"; };
  var p = function (text) { return el("p", { text: text }); };
  var kbd = function (text) { return el("kbd", { class: "kbd-hint", text: text }); };

  // A token made right inside a guide, for apps that use one
  function tokenMaker(name, redraw) {
    if (freshToken) {
      return el("div", { class: "token-once", role: "status" }, [el("b", { text: "Your token. Copy it now: it won't be shown again." }), codeBlock(freshToken)]);
    }
    var b = el("button", { type: "button", class: "btn btn-primary btn-sm", html: K.icon("plus") + "Create a token for " + name });
    b.addEventListener("click", function () {
      b.disabled = true;
      K.api("/api/account/agents", { method: "POST", body: { name: name } }).then(function (r) { freshToken = r.token; redraw(); load(); })
        .catch(function (e) { K.toast(e.message); b.disabled = false; });
    });
    return el("div", { class: "guide-token" }, [b, el("span", { class: "muted small", text: "Treat it like a password. You can revoke it below at any time." })]);
  }

  // Each assistant: how it signs in, how to recognise its connection, and the steps
  var APPS = [
    {
      id: "claude", name: "Claude", logo: "Claude", how: "Sign in with Kowari", time: "About 2 minutes", match: /^claude(\.ai)?$|claude desktop|anthropic/i,
      steps: [
        { title: "Open connectors", body: function () { return [p("In Claude (claude.ai or the desktop app), open Settings, then Connectors."), el("p", { class: "muted small", text: "Custom connectors are available on Claude's Pro, Max, Team and Enterprise plans." })]; } },
        { title: "Add Kowari", body: function () { return [p("Choose “Add custom connector”. Name it Kowari and paste this URL:"), codeBlock(MCP), p("Leave the advanced settings empty, then choose Add.")]; } },
        { title: "Sign in and allow", body: function () { return [p("Choose Connect next to Kowari. A Kowari page opens: sign in if asked, check what Claude will be able to do, and choose Allow."), el("p", { class: "muted small", text: "You'll come back to Claude automatically." })]; } },
        { title: "Say hello", wait: true, body: function () { return [p("Start a new chat, make sure Kowari is turned on in the tools menu, and ask:"), codeBlock("What projects do I have in Kowari?")]; } },
      ],
      tryAsking: ["Summarise my thesis proposal in Kowari", "Add a task to finish the literature review by Friday", "Find 5 recent papers on low-resource ASR and save them to my library"],
    },
    {
      id: "chatgpt", name: "ChatGPT", logo: "ChatGPT", how: "Sign in with Kowari", time: "About 3 minutes", match: /chatgpt|openai/i,
      steps: [
        { title: "Developer mode", body: function () { return [p("In ChatGPT, open Settings, then Apps & Connectors, then Advanced settings, and turn on Developer mode."), el("p", { class: "muted small", text: "Custom connectors need a Plus, Pro, Business or Enterprise plan. On a work account, your admin may need to allow them." })]; } },
        { title: "Add Kowari", body: function () { return [p("Back in Apps & Connectors, choose Create. Name it Kowari, paste this URL as the MCP server URL, and choose OAuth for authentication:"), codeBlock(MCP), p("Tick that you trust this app, then Create.")]; } },
        { title: "Sign in and allow", body: function () { return [p("ChatGPT opens a Kowari page: sign in if asked and choose Allow. You'll be sent back to ChatGPT.")]; } },
        { title: "Say hello", wait: true, body: function () { return [p("In a new chat, open the + menu, choose Developer mode (or More), add Kowari, and ask:"), codeBlock("What projects do I have in Kowari?")]; } },
      ],
      tryAsking: ["Draft the background section of my proposal in Kowari", "What's overdue in my Kowari projects?", "Search Kowari for datasets on Twi speech"],
    },
    {
      id: "claude-code", name: "Claude Code", logo: "Claude", how: "Sign in with Kowari", time: "About 1 minute", match: /claude[\s-]?code/i,
      steps: [
        { title: "Add Kowari", body: function () { return [p("In your terminal, run:"), codeBlock("claude mcp add --transport http kowari " + MCP)]; } },
        { title: "Sign in", body: function () { return [el("p", {}, ["Start Claude Code, type ", kbd("/mcp"), ", pick kowari and choose Authenticate. Your browser opens a Kowari page: sign in and choose Allow."])]; } },
        { title: "Say hello", wait: true, body: function (redraw) { return [p("Ask Claude Code something that uses Kowari:"), codeBlock("List my Kowari projects and their next deadlines"), el("details", { class: "guide-alt" }, [el("summary", { text: "Can't sign in from the terminal? Use a token instead" })].concat([tokenMaker("Claude Code", redraw), codeBlock("claude mcp add --transport http kowari " + MCP + ' --header "Authorization: Bearer ' + tokenOr() + '"')]))]; } },
      ],
      tryAsking: ["Write the methodology section of my Kowari report from these notes", "Compile my LaTeX project in Kowari and fix the errors", "Turn my Kowari tasks for this week into a checklist"],
    },
    {
      id: "cursor", name: "Cursor", logo: "Cursor", how: "Token", time: "About 2 minutes", match: /cursor/i,
      steps: [
        { title: "Create a token", body: function (redraw) { return [p("Cursor connects with a personal access token."), tokenMaker("Cursor", redraw)]; } },
        { title: "Add Kowari", body: function () { return [p("Open Cursor Settings, then MCP (Tools & Integrations), and choose Add a custom MCP server. Or put this in ~/.cursor/mcp.json:"), codeBlock(JSON.stringify({ mcpServers: { kowari: { url: MCP, headers: { Authorization: "Bearer " + tokenOr() } } } }, null, 2))]; } },
        { title: "Say hello", wait: true, body: function () { return [p("Check Kowari shows a green dot in Cursor's MCP settings, then ask in the chat (agent mode):"), codeBlock("What projects do I have in Kowari?")]; } },
      ],
      tryAsking: ["Write my Kowari report's implementation chapter from this codebase", "Create Kowari tasks for the TODOs in this repo"],
    },
    {
      id: "vscode", name: "VS Code", logo: "VS Code", how: "Sign in with Kowari", time: "About 2 minutes", match: /visual studio|vs ?code|copilot/i,
      steps: [
        { title: "Add the server", body: function () { return [el("p", {}, ["Open the Command Palette (", kbd("⇧⌘P"), " or ", kbd("Ctrl+Shift+P"), "), run “MCP: Add Server…”, choose HTTP, and paste:"]), codeBlock(MCP), p("Name it kowari and save it for your user (all workspaces).")]; } },
        { title: "Sign in", body: function () { return [p("VS Code asks to sign in to Kowari: allow it, sign in on the Kowari page and choose Allow.")]; } },
        { title: "Say hello", wait: true, body: function () { return [p("Open Copilot Chat in Agent mode, check Kowari's tools are ticked in the tools picker, and ask:"), codeBlock("What projects do I have in Kowari?")]; } },
      ],
      tryAsking: ["Document this project in my Kowari report", "What's due this week in Kowari?"],
    },
    {
      id: "other", name: "Other apps", logo: "MCP", how: "Sign in or token", time: "A few minutes", match: null,
      steps: [
        { title: "Find MCP settings", body: function () { return [p("Kowari works with any app that supports remote MCP servers over HTTP (Windsurf, Zed, Gemini CLI, Goose, Cline…). Look for MCP, Connectors or Tools in its settings.")]; } },
        { title: "Add Kowari", body: function (redraw) { return [p("If the app supports signing in (OAuth), just give it this URL:"), codeBlock(MCP), p("Otherwise create a token and use this configuration:"), tokenMaker("My agent", redraw), codeBlock(JSON.stringify({ mcpServers: { kowari: { url: MCP, headers: { Authorization: "Bearer " + tokenOr() } } } }, null, 2))]; } },
        { title: "Say hello", wait: true, body: function () { return [p("Ask your assistant something that uses Kowari:"), codeBlock("What projects do I have in Kowari?")]; } },
      ],
      tryAsking: ["What projects do I have in Kowari?", "Save this paper to my Kowari library"],
    },
  ];

  // "Used 5 min ago · connected 3 Dec", or just when it connected if it hasn't been used yet
  function usage(c) {
    var since = c.connectedAt || c.createdAt;
    if (c.lastUsedAt) return "Used " + ago(c.lastUsedAt) + (since ? " · connected " + ago(since) : "");
    return "Connected " + ago(since) + " · not used yet";
  }

  // The most recent connection that looks like this app
  function connectionFor(app) {
    if (!data || !app.match) return null;
    return data.apps.concat(data.tokens).filter(function (c) { return app.match.test(c.name); }).sort(function (a, b) { return (b.lastUsedAt || b.connectedAt || b.createdAt || 0) - (a.lastUsedAt || a.connectedAt || a.createdAt || 0); })[0] || null;
  }

  // ---------- the guided setup ----------
  var guide = null;
  function openGuide(app) {
    closeGuide();
    var start = Date.now();
    var before = {};
    (data ? data.apps : []).forEach(function (a) { before[a.id] = true; });
    var step = 0;
    var done = null; // what connected, once we see it
    var overlay = el("div", { class: "modal-backdrop guide-backdrop" });
    var modal = el("div", { class: "modal guide-modal", role: "dialog", "aria-modal": "true", "aria-label": "Connect " + app.name });
    overlay.append(modal);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeGuide(); });
    document.body.append(overlay);
    guide = { overlay: overlay, timer: null, onKey: function (e) { if (e.key === "Escape") closeGuide(); } };
    document.addEventListener("keydown", guide.onKey);

    // Has the agent reached Kowari since the guide opened?
    function check() {
      return K.api("/api/account/agents").then(function (d) {
        data = d;
        var fresh = d.apps.filter(function (a) { return !before[a.id] || (a.lastUsedAt && a.lastUsedAt > start); })[0]
          || d.tokens.filter(function (t) { return t.lastUsedAt && t.lastUsedAt > start; })[0];
        var call = d.recent.filter(function (c) { return c.at > start; })[0];
        if (fresh || call) { done = { name: (fresh && fresh.name) || (call && call.agent) || app.name, tool: call ? call.tool : null }; paint(); render(); }
        return Boolean(done);
      }).catch(function () { return false; });
    }
    guide.timer = setInterval(function () { if (!done && document.visibilityState === "visible") check(); }, 3000);

    function paint() {
      if (done) {
        clearInterval(guide.timer);
        modal.replaceChildren(
          el("div", { class: "guide-success" }, [
            el("div", { class: "guide-burst", "aria-hidden": "true" }, [window.KowariAgents.tile(app.logo, 56), el("span", { class: "guide-check", html: K.icon("check") })].concat(confetti())),
            el("h2", { text: "Congratulations! " + (app.match && !app.match.test(done.name) ? done.name : app.name) + " is connected" }),
            el("p", { class: "muted", text: (done.tool ? "It just used Kowari (" + done.tool.replace(/_/g, " ") + "). " : "Kowari can see it now. ") + "It works as you, and every change it makes shows in the document's history." }),
            el("div", { class: "guide-try" }, [el("p", { class: "rv-label", text: "Things to try" })].concat(app.tryAsking.map(function (t) {
              return el("div", { class: "guide-try-row" }, [el("span", { text: "“" + t + "”" }), copyButton(t, "")]);
            }))),
            el("div", { class: "card-actions" }, [el("span", { class: "spacer" }), el("button", { type: "button", class: "btn btn-primary", text: "Done", onclick: closeGuide })]),
          ]),
        );
        modal.querySelector(".btn-primary").focus();
        return;
      }
      var s = app.steps[step];
      var last = step === app.steps.length - 1;
      var next = el("button", { type: "button", class: "btn btn-primary btn-sm", html: last ? K.icon("check") + "I've asked it" : "Next" + K.icon("chev") });
      next.addEventListener("click", function () {
        if (!last) { step++; paint(); return; }
        next.disabled = true;
        next.textContent = "Checking…";
        check().then(function (ok) { if (!ok) { next.disabled = false; next.innerHTML = K.icon("check") + "Check again"; waiting.classList.add("late"); } });
      });
      var waiting = s.wait ? el("div", { class: "guide-wait", role: "status", "aria-live": "polite" }, [
        el("span", { class: "guide-spinner", "aria-hidden": "true" }),
        el("div", {}, [el("b", { text: "Waiting for " + app.name + " to reach Kowari…" }), el("span", { class: "muted small", text: "This updates by itself as soon as it connects." })]),
        el("details", { class: "guide-help" }, [el("summary", { text: "Not working?" }), el("ul", {}, [
          el("li", { text: "Make sure the URL is exactly " + MCP + " (no spaces, nothing after /mcp)." }),
          el("li", { text: "If you weren't asked to sign in, remove Kowari from the app and add it again." }),
          el("li", { text: "Signed in to a different Kowari account? Disconnect it below and connect again." }),
          el("li", { text: "Some apps only load new connectors after a restart." }),
        ])]),
      ]) : null;
      modal.replaceChildren(
        el("div", { class: "guide-head" }, [
          window.KowariAgents.tile(app.logo, 36),
          el("div", {}, [el("h2", { text: "Connect " + app.name }), el("p", { class: "muted small", text: app.how + " · " + app.time })]),
          el("span", { class: "spacer" }),
          el("button", { type: "button", class: "icon-btn", "aria-label": "Close", html: K.icon("x"), onclick: closeGuide }),
        ]),
        el("ol", { class: "guide-steps", "aria-label": "Steps" }, app.steps.map(function (st, i) {
          var b = el("button", { type: "button", class: "guide-step" + (i === step ? " on" : i < step ? " done" : ""), "aria-current": i === step ? "step" : null }, [
            el("span", { class: "guide-num", html: i < step ? K.icon("check") : String(i + 1) }), el("span", { class: "guide-step-name", text: st.title }),
          ]);
          b.addEventListener("click", function () { step = i; paint(); });
          return el("li", {}, [b]);
        })),
        el("div", { class: "guide-body" }, [el("p", { class: "guide-kicker", text: "Step " + (step + 1) + " of " + app.steps.length }), el("h3", { text: s.title })].concat(s.body(paint), [waiting])),
        el("div", { class: "guide-foot" }, [
          step ? el("button", { type: "button", class: "btn btn-ghost btn-sm", html: K.icon("left") + "Back", onclick: function () { step--; paint(); } }) : null,
          el("span", { class: "spacer" }),
          next,
        ]),
      );
      var focus = modal.querySelector(".guide-body h3");
      if (focus) { focus.tabIndex = -1; focus.focus({ preventScroll: true }); }
    }
    paint();
  }
  function closeGuide() {
    if (!guide) return;
    clearInterval(guide.timer);
    document.removeEventListener("keydown", guide.onKey);
    guide.overlay.remove();
    guide = null;
  }
  function confetti() {
    var colors = ["#4928fd", "#18b170", "#d99a06", "#e5484d", "#2a78d6", "#ba81ee"];
    return Array.from({ length: 18 }, function (_, i) {
      var a = (i / 18) * Math.PI * 2;
      return el("i", { class: "guide-confetti", style: "--x:" + Math.round(Math.cos(a) * 90) + "px;--y:" + Math.round(Math.sin(a) * 70) + "px;--c:" + colors[i % colors.length] + ";--d:" + (i % 4) * 40 + "ms" });
    });
  }

  // When this app was first connected (its earliest connection or token), or null
  function firstConnected(app) {
    if (!data || !app.match) return null;
    var times = data.apps.concat(data.tokens).filter(function (c) { return app.match.test(c.name); }).map(function (c) { return c.connectedAt || c.createdAt || 0; });
    return times.length ? Math.min.apply(null, times) : null;
  }
  // Connected assistants first, in the order they were connected; then the rest in the usual order
  function orderedApps() {
    return APPS.map(function (app, i) { return { app: app, at: firstConnected(app), i: i }; })
      .sort(function (a, b) {
        if ((a.at === null) !== (b.at === null)) return a.at === null ? 1 : -1;
        return a.at !== null ? a.at - b.at || a.i - b.i : a.i - b.i;
      })
      .map(function (x) { return x.app; });
  }

  // ---------- the page ----------
  function render() {
    if (!data) return;
    // One card: pick the assistant, then its setup button appears
    var order = orderedApps();
    var picks = order.map(function (app) {
      var c = connectionFor(app);
      var on = selected === app.id;
      var b = el("button", { type: "button", role: "radio", "aria-checked": String(on), tabindex: on || (!selected && app === order[0]) ? "0" : "-1", class: "agent-pick" + (on ? " on" : ""), "data-app": app.id }, [
        window.KowariAgents.tile(app.logo, 28), el("span", { text: app.name }), c ? el("i", { class: "agent-pick-dot", title: "Connected" }) : null,
      ]);
      b.addEventListener("click", function () { selected = app.id; render(); var n = root.querySelector('.agent-pick[data-app="' + app.id + '"]'); if (n) n.focus(); });
      return b;
    });
    var pickRow = el("div", { class: "agent-picks", role: "radiogroup", "aria-label": "Your assistant" }, picks);
    pickRow.addEventListener("keydown", function (e) {
      var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      var i = Math.max(0, order.findIndex(function (a) { return a.id === selected; }));
      selected = order[(i + step + order.length) % order.length].id;
      render();
      root.querySelector('.agent-pick[data-app="' + selected + '"]').focus();
    });
    var chosen = APPS.filter(function (a) { return a.id === selected; })[0];
    var detail;
    if (!chosen) {
      detail = el("p", { class: "muted small agent-pick-hint", text: "Pick the assistant you use to see how to connect it." });
    } else {
      var c = connectionFor(chosen);
      var live = c && c.lastUsedAt && Date.now() - c.lastUsedAt < 10 * 60000;
      var setup = el("button", { type: "button", class: "btn btn-primary", html: K.icon("plug") + (c ? "Set it up again" : "How do I set this up?") });
      setup.addEventListener("click", function () { openGuide(chosen); });
      detail = el("div", { class: "agent-detail" }, [
        window.KowariAgents.tile(chosen.logo, 44),
        el("div", { class: "agent-detail-text" }, [
          el("b", {}, [chosen.name, c ? el("span", { class: "agent-state" + (live ? " live" : "") }, [el("i"), live ? "Active now" : "Connected"]) : null]),
          el("span", { class: "muted small", text: c ? usage(c) : chosen.how + " · " + chosen.time + " · " + chosen.steps.length + " steps" }),
        ]),
        setup,
      ]);
    }
    var cards = el("section", { class: "card agent-connect" }, [
      el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Connect an assistant" }), el("p", { text: "Choose yours, then follow the guide. We'll tell you when it's connected." })])]),
      pickRow, detail,
    ]);

    var nameInput = el("input", { type: "text", placeholder: "What it's for, e.g. Claude Code on my laptop", maxlength: "60", "aria-label": "Token name" });
    var make = el("button", { type: "submit", class: "btn btn-primary btn-sm", text: "Create token" });
    var form = el("form", { class: "agent-new" }, [el("label", { class: "input" }, [nameInput]), make]);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      make.disabled = true;
      K.api("/api/account/agents", { method: "POST", body: { name: nameInput.value } }).then(function (r) { freshToken = r.token; return load(); })
        .catch(function (err) { K.toast(err.message); make.disabled = false; });
    });
    var revoke = function (id, what) {
      var b = el("button", { type: "button", class: "btn btn-ghost btn-sm danger-text", text: what });
      b.addEventListener("click", function () {
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Click to confirm"; setTimeout(function () { b.dataset.sure = ""; b.textContent = what; }, 4000); return; }
        K.api("/api/account/agents/" + encodeURIComponent(id), { method: "DELETE" }).then(function () { K.toast(what === "Disconnect" ? "Disconnected" : "Token revoked"); load(); }).catch(function (err) { K.toast(err.message); });
      });
      return b;
    };
    var row = function (name, meta, action) { return el("li", { class: "agent-row" }, [window.KowariAgents.tile(name, 34), el("div", {}, [el("b", { text: name }), el("span", { class: "muted small", text: meta })]), action]); };

    root.replaceChildren(
      cards,
      el("div", { class: "agents-grid" }, [
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Connected apps" }), el("p", { text: "Apps that signed in with your Kowari account." })])]),
          data.apps.length ? el("ul", { class: "agent-list" }, data.apps.map(function (a) { return row(a.name, usage(a), revoke(a.id, "Disconnect")); })) : el("p", { class: "muted small", text: "No apps connected yet. Pick an assistant above to get started." }),
          el("div", { class: "mcp-url" }, [el("span", { class: "muted small", text: "Kowari's MCP server" }), codeBlock(MCP)]),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "Personal access tokens" }), el("p", { text: "For tools that don't sign in. Treat a token like a password." })])]),
          freshToken ? el("div", { class: "token-once", role: "status" }, [el("b", { text: "Your new token. Copy it now: it won't be shown again." }), codeBlock(freshToken)]) : null,
          form,
          data.tokens.length ? el("ul", { class: "agent-list" }, data.tokens.map(function (t) { return row(t.name, t.prefix + "… · " + (t.lastUsedAt ? "used " + ago(t.lastUsedAt) : "not used yet") + " · created " + ago(t.createdAt), revoke(t.id, "Revoke")); })) : null,
        ]),
      ]),
      data.recent.length ? el("section", { class: "card" }, [
        el("div", { class: "card-head" }, [el("div", {}, [el("h2", { text: "What agents did recently" })])]),
        el("div", { class: "admin-table" }, [el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Action", "Agent", "Result", "When"].map(function (h) { return el("th", { text: h }); }))]),
          el("tbody", {}, data.recent.map(function (c) {
            return el("tr", {}, [el("td", { text: c.tool.replace(/_/g, " ") }), el("td", {}, [c.agent ? el("span", { class: "agent-name" }, [window.KowariAgents.tile(c.agent, 18), el("span", { text: c.agent })]) : ""]), el("td", {}, [el("span", { class: "pill " + (c.ok ? "ok" : "bad"), text: c.ok ? "Done" : "Failed" })]), el("td", { text: ago(c.at) })]);
          })),
        ])]),
      ]) : null,
    );
  }

  function load() {
    return K.api("/api/account/agents").then(function (d) { data = d; render(); }).catch(function (err) { root.replaceChildren(el("p", { class: "muted", text: err.message })); });
  }

  K.user.then(function (user) {
    if (!user) return;
    load().then(function () {
      // /agents?setup=claude opens that guide straight away
      var want = new URLSearchParams(location.search).get("setup");
      var app = APPS.filter(function (a) { return a.id === want; })[0];
      if (app) { selected = app.id; render(); openGuide(app); }
    });
  });
})();
