// Settings → Agents: how to connect an MCP client, personal access tokens, connected apps, recent activity
(function () {
  var K = window.Kowari;
  var el = K.el;
  var root = document.querySelector("[data-agents]");
  if (!root) return;
  var MCP = location.origin + "/mcp";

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
    b.addEventListener("click", function () { navigator.clipboard.writeText(text).then(function () { K.toast("Copied"); }); });
    return b;
  }
  function codeBlock(text) {
    return el("div", { class: "code-row" }, [el("pre", {}, [el("code", { text: text })]), copyButton(text)]);
  }

  // Ways to connect: apps with OAuth just need the URL; command-line tools use a token
  var GUIDES = [
    { id: "apps", label: "Claude · ChatGPT", logos: ["Claude", "ChatGPT"], body: function () {
      return [
        el("p", { text: "In Claude (Settings → Connectors → Add custom connector) or ChatGPT (Settings → Connectors, developer mode), add Kowari with this URL. You'll be asked to sign in and allow access." }),
        codeBlock(MCP),
      ];
    } },
    { id: "claude-code", label: "Claude Code", logos: ["Claude"], body: function (token) {
      return [
        el("p", { text: "Run this in your terminal. Then type /mcp in Claude Code: Kowari asks you to sign in." }),
        codeBlock("claude mcp add --transport http kowari " + MCP),
        el("p", { class: "muted small", text: "Or use a token instead of signing in:" }),
        codeBlock("claude mcp add --transport http kowari " + MCP + ' --header "Authorization: Bearer ' + (token || "YOUR_TOKEN") + '"'),
      ];
    } },
    { id: "cursor", label: "Cursor · VS Code · others", logos: ["Cursor", "VS Code"], body: function (token) {
      return [
        el("p", { text: "Add this to the app's MCP settings (for Cursor, ~/.cursor/mcp.json). Apps that support OAuth can leave out the headers and sign in instead." }),
        codeBlock(JSON.stringify({ mcpServers: { kowari: { url: MCP, headers: { Authorization: "Bearer " + (token || "YOUR_TOKEN") } } } }, null, 2)),
      ];
    } },
  ];
  var guide = "apps";
  var freshToken = null;

  async function draw() {
    var data = await K.api("/api/account/agents");
    var tabs = el("div", { class: "idea-tabs", role: "tablist" });
    var guideBody = el("div", { class: "agent-guide" });
    GUIDES.forEach(function (g) {
      var b = el("button", { type: "button", role: "tab", class: "agent-tab", "aria-selected": String(g.id === guide) }, g.logos.map(function (n) { return window.KowariAgents.tile(n, 16); }).concat([el("span", { text: g.label })]));
      b.addEventListener("click", function () { guide = g.id; tabs.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); }); guideBody.replaceChildren.apply(guideBody, g.body(freshToken)); });
      tabs.append(b);
    });
    guideBody.replaceChildren.apply(guideBody, GUIDES.filter(function (g) { return g.id === guide; })[0].body(freshToken));

    // New token
    var nameInput = el("input", { type: "text", placeholder: "What it's for, e.g. Claude Code on my laptop", maxlength: "60", "aria-label": "Token name" });
    var make = el("button", { type: "submit", class: "btn btn-primary btn-sm", text: "Create token" });
    var form = el("form", { class: "agent-new" }, [el("label", { class: "input" }, [nameInput]), make]);
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      make.disabled = true;
      try {
        var res = await K.api("/api/account/agents", { method: "POST", body: { name: nameInput.value } });
        freshToken = res.token;
        if (guide === "apps") guide = "claude-code";
        await draw();
      } catch (err) { K.toast(err.message); make.disabled = false; }
    });

    var revoke = function (id, what) {
      var b = el("button", { type: "button", class: "btn btn-ghost btn-sm danger-text", text: what });
      b.addEventListener("click", async function () {
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Click to confirm"; setTimeout(function () { b.dataset.sure = ""; b.textContent = what; }, 4000); return; }
        try { await K.api("/api/account/agents/" + encodeURIComponent(id), { method: "DELETE" }); K.toast(what === "Disconnect" ? "Disconnected" : "Token revoked"); draw(); } catch (err) { K.toast(err.message); }
      });
      return b;
    };
    var row = function (name, meta, action) { return el("li", { class: "agent-row" }, [window.KowariAgents.tile(name, 34), el("div", {}, [el("b", { text: name }), el("span", { class: "muted small", text: meta })]), action]); };

    root.replaceChildren(
      el("div", { class: "agents-grid" }, [
        el("div", { class: "agents-col" }, [
          el("h3", { text: "Connect" }),
          el("p", { class: "muted small" }, ["Kowari's MCP server: ", el("code", { text: MCP })]),
          tabs, guideBody,
        ]),
        el("div", { class: "agents-col" }, [
          freshToken ? el("div", { class: "token-once", role: "status" }, [
            el("b", { text: "Your new token. Copy it now: it won't be shown again." }),
            codeBlock(freshToken),
          ]) : null,
          el("h3", { text: "Connected apps" }),
          data.apps.length ? el("ul", { class: "agent-list" }, data.apps.map(function (a) { return row(a.name, "Connected " + ago(a.connectedAt) + " · last used " + ago(a.lastUsedAt), revoke(a.id, "Disconnect")); })) : el("p", { class: "muted small", text: "No apps connected yet." }),
          el("h3", { text: "Personal access tokens" }),
          el("p", { class: "muted small", text: "For tools that don't sign in with OAuth. Treat a token like a password." }),
          form,
          data.tokens.length ? el("ul", { class: "agent-list" }, data.tokens.map(function (t) { return row(t.name, t.prefix + "… · created " + ago(t.createdAt) + " · last used " + ago(t.lastUsedAt), revoke(t.id, "Revoke")); })) : null,
          data.recent.length ? el("details", { class: "data-table" }, [
            el("summary", { text: "What agents did recently" }),
            el("table", {}, [el("tbody", {}, data.recent.map(function (c) {
              return el("tr", {}, [el("td", { text: c.tool.replace(/_/g, " ") }), el("td", { text: c.agent || "" }), el("td", { text: c.ok ? "done" : "failed" }), el("td", { text: ago(c.at) })]);
            }))]),
          ]) : null,
        ]),
      ]),
    );
  }

  K.user.then(function (user) {
    if (!user) return;
    draw().catch(function (err) { root.replaceChildren(el("p", { class: "muted", text: err.message })); });
    if (location.hash === "#agents") setTimeout(function () { document.getElementById("agents").scrollIntoView({ behavior: "smooth" }); }, 300);
  });
})();
