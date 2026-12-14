// GitHub-flavoured Markdown for text from GitHub (issues, pull requests, comments, reviews), built as DOM nodes
// (never innerHTML of the text), so nothing in it can run. Covers headings, paragraphs, line breaks, **bold**,
// *italic*, ~~strikethrough~~, `code`, fenced code blocks, links (web addresses only) and bare URLs, @mentions,
// #references, bulleted, numbered and task lists (nested by indentation), quotes, tables and horizontal rules.
// Images show as links. HTML in the text is shown as text.
//   window.KowariMarkdown.render(text, { repoUrl }) -> a <div class="md">
(function () {
  function node(tag, cls, children) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    (children || []).forEach(function (c) { if (c !== null && c !== undefined) n.append(c); });
    return n;
  }
  var safeUrl = function (u) { return /^https?:\/\//i.test(u) ? u : null; };

  // ---------- inline ----------
  // Tokens are found left to right; the earliest match wins, then the rest of the text continues
  var INLINE = [
    { re: /`([^`\n]+)`/, make: function (m) { return node("code", null, [m[1]]); } },
    { re: /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/, make: function (m, o) { var u = safeUrl(m[2]); return u ? link(u, m[1] ? "Image: " + m[1] : "Image") : m[0]; } },
    { re: /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/, make: function (m, o) { var u = safeUrl(m[2]); return u ? link(u, inline(m[1], o)) : m[1]; } },
    { re: /\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/, make: function (m, o) { return node("strong", null, inline(m[1] || m[2], o)); } },
    { re: /~~([^~\n]+?)~~/, make: function (m, o) { return node("del", null, inline(m[1], o)); } },
    { re: /(^|[^\w*])\*([^*\n]+?)\*(?!\w)|(^|[^\w_])_([^_\n]+?)_(?!\w)/, make: function (m, o) { return [m[1] || m[3] || "", node("em", null, inline(m[2] || m[4], o))]; } },
    { re: /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/, make: function (m) { return link(m[0], m[0]); } },
    { re: /(^|[^\w@/])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\b/, make: function (m) { return [m[1], link("https://github.com/" + m[2], "@" + m[2], "md-mention")]; } },
    { re: /(^|[^\w&/])#(\d{1,7})\b/, make: function (m, o) { return [m[1], o.repoUrl ? link(o.repoUrl + "/issues/" + m[2], "#" + m[2], "md-ref") : "#" + m[2]]; } },
  ];
  function link(href, children, cls) {
    var a = node("a", cls, [].concat(children));
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function inline(text, o) {
    var out = [];
    var rest = String(text);
    while (rest) {
      var best = null;
      INLINE.forEach(function (t) {
        var m = t.re.exec(rest);
        if (m && (!best || m.index < best.m.index)) best = { m: m, t: t };
      });
      if (!best) { out.push(rest); break; }
      if (best.m.index) out.push(rest.slice(0, best.m.index));
      out = out.concat(best.t.make(best.m, o || {}));
      rest = rest.slice(best.m.index + best.m[0].length);
    }
    return out;
  }
  // Lines inside a paragraph keep their breaks (as on GitHub comments)
  function lines(text, o) {
    var out = [];
    text.split("\n").forEach(function (l, i) { if (i) out.push(document.createElement("br")); out = out.concat(inline(l, o)); });
    return out;
  }

  // ---------- blocks ----------
  function render(text, o) {
    o = o || {};
    var src = String(text || "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
    var root = node("div", "md");
    blocks(src.split("\n"), root, o);
    return root;
  }
  var LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  function blocks(all, parent, o) {
    var i = 0;
    while (i < all.length) {
      var line = all[i];
      if (!line.trim()) { i++; continue; }
      var fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line);
      if (fence) {
        var code = [];
        i++;
        while (i < all.length && all[i].trim().indexOf(fence[1]) !== 0) code.push(all[i++]);
        i++;
        var pre = node("pre", "md-code", [node("code", fence[2] ? "lang-" + fence[2] : null, [code.join("\n")])]);
        parent.append(pre);
        continue;
      }
      var h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) { parent.append(node("h" + Math.min(6, h[1].length + 2), "md-h", inline(h[2], o))); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { parent.append(document.createElement("hr")); i++; continue; }
      if (/^\s*>/.test(line)) {
        var quoted = [];
        while (i < all.length && /^\s*>/.test(all[i])) quoted.push(all[i++].replace(/^\s*>\s?/, ""));
        var q = node("blockquote");
        blocks(quoted, q, o);
        parent.append(q);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < all.length && /^\s*\|?\s*:?-{2,}/.test(all[i + 1])) {
        var cells = function (l) { return l.trim().replace(/^\||\|$/g, "").split("|").map(function (c) { return c.trim(); }); };
        var head = cells(line);
        i += 2;
        var rows = [];
        while (i < all.length && /^\s*\|.*\|\s*$/.test(all[i])) rows.push(cells(all[i++]));
        parent.append(node("div", "md-table", [node("table", null, [
          node("thead", null, [node("tr", null, head.map(function (c) { return node("th", null, inline(c, o)); }))]),
          node("tbody", null, rows.map(function (r) { return node("tr", null, r.map(function (c) { return node("td", null, inline(c, o)); })); })),
        ])]));
        continue;
      }
      if (LIST.test(line)) { i = list(all, i, parent, o); continue; }
      var para = [];
      while (i < all.length && all[i].trim() && !LIST.test(all[i]) && !/^\s*(```|~~~|#{1,6}\s|>)/.test(all[i])) para.push(all[i++]);
      parent.append(node("p", null, lines(para.join("\n"), o)));
    }
  }
  // A list starting at line i (and the lists nested in it); returns the next line to read
  function list(all, i, parent, o) {
    var first = LIST.exec(all[i]);
    var indent = first[1].length;
    var ordered = /\d/.test(first[2]);
    var el = node(ordered ? "ol" : "ul", "md-list");
    if (ordered && parseInt(first[2], 10) !== 1) el.start = parseInt(first[2], 10);
    while (i < all.length) {
      var m = LIST.exec(all[i]);
      if (!m || m[1].length < indent) break;
      if (m[1].length > indent) { i = list(all, i, el.lastChild || el, o); continue; }
      if (/\d/.test(m[2]) !== ordered) break;
      var text = m[3];
      i++;
      // Continuation lines belong to the item
      while (i < all.length && all[i].trim() && !LIST.test(all[i]) && /^\s+/.test(all[i])) text += "\n" + all[i++].trim();
      var li = node("li");
      var task = /^\[([ xX])\]\s+(.*)$/s.exec(text);
      if (task) {
        li.className = "md-task";
        var box = document.createElement("input");
        box.type = "checkbox";
        box.disabled = true;
        box.checked = task[1] !== " ";
        li.append(box, " ");
        text = task[2];
      }
      lines(text, o).forEach(function (c) { li.append(c); });
      el.append(li);
      while (i < all.length && !all[i].trim() && i + 1 < all.length && LIST.test(all[i + 1]) && LIST.exec(all[i + 1])[1].length >= indent) i++;
    }
    parent.append(el);
    return i;
  }

  window.KowariMarkdown = { render: render };
})();
