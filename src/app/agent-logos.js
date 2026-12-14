// Logo tiles for the apps people connect to Kowari (Claude, ChatGPT, Cursor…), chosen by the app's name.
// The marks come from brands.js.
(function () {
  // The marks themselves live in brands.js (shared with the rest of Kowari)
  var SVG = (window.KowariBrands && window.KowariBrands.SVG) || {};
  var MATCH = [
    [/claude|anthropic/i, "claude", "Claude"],
    [/chatgpt|openai|codex/i, "openai", "ChatGPT"],
    [/cursor/i, "cursor", "Cursor"],
    [/windsurf|codeium/i, "windsurf", "Windsurf"],
    [/gemini|google/i, "gemini", "Gemini"],
    [/copilot|github/i, "copilot", "GitHub Copilot"],
    [/vs ?code|visual studio code/i, "vscode", "VS Code"],
    [/\bzed\b/i, "zed", "Zed"],
    [/perplexity/i, "perplexity", "Perplexity"],
    [/cline/i, "cline", "Cline"],
    [/goose/i, "goose", "Goose"],
    [/mcp|inspector|model context/i, "mcp", "MCP"],
  ];
  function which(name) {
    var n = String(name || "");
    for (var i = 0; i < MATCH.length; i++) if (MATCH[i][0].test(n)) return MATCH[i][1];
    return null;
  }
  // A square logo tile; unknown apps get their initial
  function tile(name, size) {
    var key = which(name);
    var node = document.createElement("span");
    node.className = "agent-logo" + (key ? " agent-" + key : " agent-letter");
    if (size) { node.style.width = size + "px"; node.style.height = size + "px"; }
    node.setAttribute("aria-hidden", "true");
    if (key === "vscode") {
      var img = document.createElement("img");
      img.src = "/assets/images/agents/vscode.png";
      img.alt = "";
      node.appendChild(img);
    } else if (key) node.innerHTML = SVG[key];
    else node.textContent = (String(name || "?").trim().charAt(0) || "?").toUpperCase();
    return node;
  }
  window.KowariAgents = { tile: tile, which: which };
})();
