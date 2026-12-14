// App shell shared by every signed-in page: icons, sidebar, top bar, user menu and small helpers.
(function () {
  var ICONS = {
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    cal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7M12 17h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    arrow: '<path d="M7 17L17 7M8 7h9v9"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    quote: '<path d="M7 7h4v4H8c0 2 1 3 3 3v2c-3 0-5-2-5-5zM14 7h4v4h-3c0 2 1 3 3 3v2c-3 0-5-2-5-5z"/>',
    code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 15h6"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
    flag: '<path d="M5 21V4h11l-1.5 4L16 12H5"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    zoomin: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6M11 8v6"/>',
    zoomout: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6"/>',
    database: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    kanban: '<rect x="3.5" y="4" width="5" height="14" rx="1.5"/><rect x="10" y="4" width="5" height="9" rx="1.5"/><rect x="16.5" y="4" width="4" height="11" rx="1.5"/>',
    rows: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    gantt: '<path d="M4 6h8M7 12h10M10 18h10"/>',
    sort: '<path d="M4 7h10M4 12h7M4 17h4M17 6v12M14 15l3 3 3-3"/>',
    smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
    at: '<circle cx="12" cy="12" r="3.5"/><path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7"/>',
    hash: '<path d="M9 4L7 20M17 4l-2 16M4.5 9h15M3.5 15h15"/>',
    reply: '<path d="M9 8L4 12.5 9 17M4.5 12.5H14a6 6 0 0 1 6 6"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    dot: '<circle cx="12" cy="12" r="3"/>',
    grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    plug: '<path d="M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
    shapes: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><circle cx="17" cy="7" r="3.5"/><path d="M12 13.5l4.5 7.5h-9z"/>',
    upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
    note: '<path d="M15.5 3.5H6a2.5 2.5 0 0 0-2.5 2.5v12A2.5 2.5 0 0 0 6 20.5h12a2.5 2.5 0 0 0 2.5-2.5V8.5z"/><path d="M15 3.5V9h5.5"/>',
    sticky: '<path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/>',
    board: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21l4-4 4 4M7 13l3-3 2 2 4-4"/>',
    pen: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7.5 18.5l-4 1 1-4z"/>',
    marker: '<path d="M9 11l-5 5v4h4l5-5M14 5l5 5-6 6-5-5z"/>',
    square: '<rect x="4" y="4" width="16" height="16" rx="2.5"/>',
    circle: '<circle cx="12" cy="12" r="8.5"/>',
    line: '<path d="M5 19L19 5"/>',
    arrowup: '<path d="M5 19L19 5M10 5h9v9"/>',
    type: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
    eraser: '<path d="M20 20H8.5L4 15.5a2 2 0 0 1 0-2.8l8.7-8.7a2 2 0 0 1 2.8 0L20 8.5a2 2 0 0 1 0 2.8L11.5 20"/><path d="M9 9l6 6"/>',
    hand: '<path d="M18 11V6.5a1.5 1.5 0 0 0-3 0V11M15 10V4.5a1.5 1.5 0 0 0-3 0V10M12 10V5.5a1.5 1.5 0 0 0-3 0V14"/><path d="M18 8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1.5a7 7 0 0 1-5.6-2.8L4 15.5a1.6 1.6 0 0 1 2.4-2L9 15"/>',
    pointer: '<path d="M5 3.5l13 6.5-5.5 2-2 5.5z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    review: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/>',
    tag: '<path d="M3.5 12V4.5a1 1 0 0 1 1-1H12l8.5 8.5-8.5 8.5z"/><circle cx="8" cy="8" r="1.3"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    checklist: '<path d="M3.5 6l1.5 1.5L8 4.5M3.5 13l1.5 1.5L8 11.5M11 6h9.5M11 13h9.5M11 19.5h9.5"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16l4-5 3 3 5-7"/>',
    hf: '<circle cx="12" cy="12" r="9"/><path d="M8.5 10h.01M15.5 10h.01M8.5 14.5c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2"/>',
  };

  function sprite() {
    var symbols = Object.keys(ICONS).map(function (name) {
      return '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + ICONS[name] + "</symbol>";
    }).join("");
    var holder = document.createElement("div");
    holder.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + symbols + "</svg>";
    document.body.prepend(holder.firstChild);
  }

  function icon(name, extraClass) {
    return '<svg class="i' + (extraClass ? " " + extraClass : "") + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }

  var NAV = [
    { title: "Workspace", items: [
      { page: "dashboard", href: "/dashboard", icon: "grid", label: "Overview" },
      { page: "research", href: "/research", icon: "search", label: "Research", feature: "research" },
      { page: "datasets", href: "/datasets", icon: "database", label: "Datasets", feature: "datasets" },
      { page: "library", href: "/library", icon: "bookmark", label: "Library", feature: "library" },
      { page: "projects", href: "/projects", icon: "folder", label: "Projects", feature: "projects" },
      { page: "team", href: "/team", icon: "users", label: "Team" },
      { page: "ideas", href: "/ideas", icon: "bulb", label: "Ideas", feature: "ideas" },
      { page: "documents", href: "/documents", icon: "doc", label: "Documents", feature: "documents" },
      { page: "resources", href: "/resources", icon: "shapes", label: "Resources", feature: "diagrams" },
      { page: "agents", href: "/agents", icon: "plug", label: "Agents", feature: "agents" },
    ] },
    { title: "Project", items: [{ page: "milestones", href: "/milestones", icon: "cal", label: "Milestones", feature: "projects" }] },
  ];

  function buildSidebar(active, collapsible) {
    var groups = NAV.map(function (group) {
      var items = group.items.map(function (item) {
        if (!item.href) return '<a class="nav-item" aria-disabled="true">' + icon(item.icon) + '<span class="nav-label">' + item.label + '</span><span class="soon">Soon</span></a>';
        var on = item.page === active;
        return '<a class="nav-item' + (on ? " active" : "") + '" href="' + item.href + '"' + (on ? ' aria-current="page"' : "") + (item.feature ? ' data-feature="' + item.feature + '"' : "") + ">" + icon(item.icon) + '<span class="nav-label">' + item.label + "</span></a>";
      }).join("");
      return '<nav class="nav-group"><span class="nav-title">' + group.title + "</span>" + items + "</nav>";
    }).join("");
    var aside = document.createElement("aside");
    aside.className = "sidebar";
    aside.id = "sidebar";
    aside.innerHTML =
      '<div class="sidebar-head"><a class="logo" href="/dashboard"><img src="/assets/images/logos/favicon.svg" alt=""><span class="nav-label">Kowari</span></a>' +
      (collapsible ? '<button class="sidebar-toggle" type="button" aria-label="Collapse sidebar">' + icon("left") + "</button>" : "") + "</div>" + groups +
      '<nav class="nav-group sidebar-foot"><a class="nav-item" href="/contact.html">' + icon("help") + '<span class="nav-label">Help &amp; support</span></a><a class="nav-item' + (active === "settings" ? ' active" aria-current="page' : "") + '" href="/settings">' + icon("gear") + '<span class="nav-label">Settings</span></a></nav>';
    return aside;
  }

  // ---------- theme: light, dark or follow the device (saved per browser) ----------
  // Each page's <head> sets data-theme before the first paint; this keeps it in sync and drives the controls.
  var THEME_KEY = "kowari-theme";
  var darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  var THEMES = [["light", "Light", "sun"], ["dark", "Dark", "moon"], ["system", "System", "monitor"]];
  function themePref() { try { return localStorage.getItem(THEME_KEY) || "system"; } catch (e) { return "system"; } }
  function isDark() { var p = themePref(); return p === "dark" || (p === "system" && !!darkQuery && darkQuery.matches); }
  function applyTheme() {
    var dark = isDark();
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      b.innerHTML = icon(dark ? "sun" : "moon");
      b.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
      b.title = dark ? "Light mode" : "Dark mode";
    });
    document.querySelectorAll("[data-theme-options]").forEach(drawThemeOptions);
    document.dispatchEvent(new CustomEvent("kowari:theme", { detail: { dark: dark, pref: themePref() } }));
  }
  function setTheme(pref) {
    try { if (pref === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, pref); } catch (e) {}
    applyTheme();
  }
  function drawThemeOptions(box) {
    var pref = themePref();
    var compact = box.hasAttribute("data-compact");
    box.innerHTML = "";
    THEMES.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(pref === t[0]));
      b.className = (compact ? "theme-chip" : "theme-card") + (pref === t[0] ? " on" : "");
      b.innerHTML = compact ? icon(t[2]) + "<span>" + t[1] + "</span>"
        : '<span class="theme-preview theme-' + t[0] + '" aria-hidden="true"><i></i><i></i><i></i></span><span class="theme-name">' + icon(t[2]) + t[1] + "</span>";
      b.addEventListener("click", function (e) { e.stopPropagation(); setTheme(t[0]); });
      box.appendChild(b);
    });
  }
  if (darkQuery) {
    var onSystem = function () { if (themePref() === "system") applyTheme(); };
    if (darkQuery.addEventListener) darkQuery.addEventListener("change", onSystem); else if (darkQuery.addListener) darkQuery.addListener(onSystem);
  }
  // Changed in another tab
  window.addEventListener("storage", function (e) { if (e.key === THEME_KEY) applyTheme(); });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-theme-toggle]");
    if (t) setTheme(isDark() ? "light" : "dark");
  });

  function buildTopbar(crumb) {
    var header = document.createElement("header");
    header.className = "topbar";
    header.innerHTML =
      '<button class="btn btn-ghost btn-sm menu-btn" type="button" aria-label="Open menu" aria-controls="sidebar">' + icon("menu") + "</button>" +
      '<div class="crumbs">' + icon("grid") + "Workspace" + icon("chev", "i-sm") + "<b></b></div>" +
      '<span class="spacer"></span>' +
      '<button class="cmdk-btn" type="button" aria-label="Open the command palette" title="Search everything">' + icon("search") + '<span>Jump to…</span><kbd>' + (navigator.platform.indexOf("Mac") > -1 ? "⌘K" : "Ctrl K") + '</kbd></button>' +
      '<form class="search" action="/research" role="search">' + icon("search") + '<input type="search" name="q" placeholder="Search papers" aria-label="Search papers"></form>' +
      '<div class="user-menu"><button class="avatar" type="button" aria-haspopup="true" aria-expanded="false" data-user="initials">··</button>' +
      '<div class="dropdown" role="menu"><div class="who"><b data-user="name">&nbsp;</b><span data-user="email">&nbsp;</span></div>' +
      '<a class="menu-link" role="menuitem" href="/settings">' + icon("gear") + "Settings</a>" +
      '<p class="menu-label">Theme</p><div class="menu-theme" role="radiogroup" aria-label="Theme" data-theme-options data-compact></div>' +
      '<button type="button" role="menuitem" data-logout>' + icon("logout") + "Log out</button></div></div>";
    header.querySelector(".crumbs b").textContent = crumb;
    return header;
  }

  // DiceBear profile pictures (https://www.dicebear.com); the server stores only { style, seed }
  function avatarUrl(avatar, size) {
    if (!avatar || !avatar.style) return "";
    // Served and cached by Kowari (functions/avatars), which fetches each picture from DiceBear once
    return "/avatars/" + encodeURIComponent(avatar.style) + "/" + encodeURIComponent(avatar.seed) + ".svg";
  }

  // An <img> profile picture that falls back to initials if DiceBear can't be reached
  function avatarEl(avatar, name, className) {
    var parts = String(name || "?").trim().split(/\s+/);
    var initials = (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
    var holder = document.createElement("span");
    holder.className = "avatar " + (className || "");
    holder.textContent = initials;
    if (avatar && avatar.style) {
      var img = document.createElement("img");
      img.alt = "";
      // Not lazy: the image isn't in the page until it has loaded, and a detached lazy image never loads
      img.src = avatarUrl(avatar, 96);
      img.onload = function () { holder.textContent = ""; holder.appendChild(img); holder.classList.add("has-img"); };
    }
    return holder;
  }

  async function api(path, options) {
    options = options || {};
    var init = { method: options.method || "GET", credentials: "same-origin", headers: {} };
    if (options.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    var res = await fetch(path, init);
    if (res.status === 401) {
      window.location.replace("/login");
      throw new Error("Not signed in");
    }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var err = new Error(data.error || "Something went wrong. Please try again.");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  var toastTimer;
  function toast(message) {
    var el = document.querySelector(".toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value; // only ever used with icon() markup
      else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
      // Links often come from source APIs, so only allow web and in-app URLs
      else if (key === "href" && !/^(https?:\/\/|\/(?!\/)|#)/i.test(String(value))) return;
      else node.setAttribute(key, value === true ? "" : value);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  var userPromise = fetch("/api/auth/me", { credentials: "same-origin" }).then(function (res) {
    if (res.status === 401) {
      window.location.replace("/login");
      return null;
    }
    return res.json().then(function (body) { return body.user; });
  });

  function mount() {
    var app = document.querySelector(".app");
    var main = app.querySelector(".main");
    sprite();
    // Only pages showing an open document can collapse the sidebar (they start collapsed)
    var collapsible = app.hasAttribute("data-sidebar");
    app.insertBefore(buildSidebar(app.getAttribute("data-page"), collapsible), main);
    main.insertBefore(buildTopbar(app.getAttribute("data-title") || ""), main.firstChild);
    applyTheme();

    var avatar = main.querySelector(".avatar");
    userPromise.then(function (user) {
      if (!user) return;
      var parts = user.name.trim().split(/\s+/);
      var values = {
        name: user.name,
        first: parts[0],
        email: user.email,
        initials: (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase(),
      };
      document.querySelectorAll("[data-user]").forEach(function (node) {
        node.textContent = values[node.getAttribute("data-user")];
      });
      // Profile picture in the top bar
      if (user.avatar) {
        var img = document.createElement("img");
        img.alt = "";
        img.src = avatarUrl(user.avatar, 96);
        img.onload = function () { avatar.textContent = ""; avatar.appendChild(img); avatar.classList.add("has-img"); };
      }
      // Feature gating: hide what this person can't use (the server enforces it too)
      var features = user.features || {};
      document.querySelectorAll("[data-feature]").forEach(function (node) {
        var needs = node.getAttribute("data-feature").split(" ");
        if (needs.some(function (f) { return features[f] === false; })) node.hidden = true;
      });
      // Arrived here because a feature is switched off for this account
      var unavailable = new URLSearchParams(location.search).get("unavailable");
      if (unavailable) {
        toast("That part of Kowari isn't available on your account yet. Ask your admin if you need it.");
        try { var u = new URL(location.href); u.searchParams.delete("unavailable"); history.replaceState(null, "", u); } catch (e) {}
      }
      // Admins get a link to the admin dashboard
      if (user.isAdmin && !document.querySelector('.sidebar-foot a[href="/admin"]')) {
        var foot = document.querySelector(".sidebar-foot");
        var on = app.getAttribute("data-page") === "admin";
        var link = el("a", { class: "nav-item" + (on ? " active" : ""), href: "/admin", html: icon("shield") + '<span class="nav-label">Admin</span>' });
        if (on) link.setAttribute("aria-current", "page");
        foot.insertBefore(link, foot.firstChild);
      }
      app.classList.remove("loading");
    });

    var dropdown = main.querySelector(".dropdown");
    avatar.addEventListener("click", function (event) {
      event.stopPropagation();
      avatar.setAttribute("aria-expanded", String(dropdown.classList.toggle("open")));
    });
    var sidebar = document.getElementById("sidebar");
    // Collapsed sidebar: show each icon's name in a tooltip on hover or keyboard focus.
    // It lives on <body> so the scrolling sidebar can't clip it.
    var tip = document.createElement("div");
    tip.className = "nav-tip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    document.body.appendChild(tip);
    function hideTip() { tip.hidden = true; }
    // Pages with data-sidebar="collapsed" (an open document) start as a narrow icon rail
    var toggle = sidebar.querySelector(".sidebar-toggle");
    if (toggle) {
      var setCollapsed = function (collapsed) {
        app.classList.toggle("sidebar-collapsed", collapsed);
        toggle.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
        toggle.setAttribute("aria-expanded", String(!collapsed));
        hideTip();
      };
      setCollapsed(app.getAttribute("data-sidebar") === "collapsed");
      toggle.addEventListener("click", function () { setCollapsed(!app.classList.contains("sidebar-collapsed")); });
    }
    function showTip(target) {
      if (!app.classList.contains("sidebar-collapsed")) return;
      var label = target.getAttribute("aria-label") || (target.querySelector(".nav-label") || target).textContent.trim();
      if (!label) return;
      tip.textContent = label + (target.getAttribute("aria-disabled") === "true" ? " (soon)" : "");
      tip.hidden = false;
      var r = target.getBoundingClientRect();
      tip.style.left = r.right + 10 + "px";
      tip.style.top = r.top + r.height / 2 - tip.offsetHeight / 2 + "px";
    }
    sidebar.addEventListener("mouseover", function (event) {
      var target = event.target.closest(".nav-item, .logo, .sidebar-toggle");
      if (target) showTip(target); else hideTip();
    });
    sidebar.addEventListener("mouseleave", hideTip);
    sidebar.addEventListener("focusin", function (event) {
      var target = event.target.closest(".nav-item, .logo, .sidebar-toggle");
      if (target) showTip(target);
    });
    sidebar.addEventListener("focusout", hideTip);
    main.querySelector(".menu-btn").addEventListener("click", function (event) {
      event.stopPropagation();
      sidebar.classList.toggle("open");
    });
    document.addEventListener("click", function (event) {
      if (!dropdown.contains(event.target)) {
        dropdown.classList.remove("open");
        avatar.setAttribute("aria-expanded", "false");
      }
      if (!sidebar.contains(event.target)) sidebar.classList.remove("open");
    });
    main.querySelector("[data-logout]").addEventListener("click", function () {
      fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).finally(function () {
        window.location.replace("/login");
      });
    });
  }

  // Untitled UI solid file icons (from /app/file-icons.js, loaded by pages that list files)
  function fileIcon(kind, size) { return window.KowariFileIcon ? window.KowariFileIcon(kind, size) : icon("doc"); }
  // Command palette: loaded the first time it's opened (same version tag as this script)
  var paletteLoading = null;
  function openPalette() {
    if (window.KowariPalette) return window.KowariPalette.open();
    if (paletteLoading) return;
    var me = document.querySelector('script[src*="/app/shell.js"]');
    var version = me ? (me.getAttribute("src").split("?")[1] || "") : "";
    paletteLoading = document.createElement("script");
    paletteLoading.src = "/app/palette.js" + (version ? "?" + version : "");
    paletteLoading.onload = function () { window.KowariPalette.open(); };
    document.head.appendChild(paletteLoading);
  }
  document.addEventListener("keydown", function (e) {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
  });
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".cmdk-btn")) openPalette(); });

  // For page scripts: can this person use a feature? (true until the user has loaded)
  var featureCache = null;
  userPromise.then(function (u) { featureCache = (u && u.features) || {}; });
  function can(feature) { return !featureCache || featureCache[feature] !== false; }

  // A service's logo (GitHub, Hugging Face, Claude…) as HTML, from brands.js; "" when there's none
  function brand(key, size) { return window.KowariBrands ? window.KowariBrands.html(key, size) : ""; }
  window.Kowari = { api: api, toast: toast, el: el, icon: icon, brand: brand, fileIcon: fileIcon, user: userPromise, avatarUrl: avatarUrl, avatarEl: avatarEl, can: can, theme: { get: themePref, set: setTheme, isDark: isDark } };
  mount();
})();
