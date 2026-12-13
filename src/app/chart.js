// Single-series line chart (inline SVG) with a crosshair tooltip and keyboard support.
// Used for World Bank indicator time series.
(function () {
  var NS = "http://www.w3.org/2000/svg";

  function svg(tag, attrs) {
    var node = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  function niceStep(range, ticks) {
    var raw = range / ticks;
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  }

  function formatter(maxAbs) {
    if (maxAbs >= 1e6) return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
    if (maxAbs >= 100) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
    if (maxAbs >= 1) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
    return new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
  }

  // points: [[year, value], ...] sorted by year; options: { label, unit }
  function lineChart(container, points, options) {
    options = options || {};
    container.replaceChildren();
    container.classList.add("chart");
    var tooltip = document.createElement("div");
    tooltip.className = "chart-tip";
    tooltip.setAttribute("role", "status");
    var holder = document.createElement("div");
    holder.className = "chart-plot";
    container.append(holder, tooltip);

    var values = points.map(function (p) { return p[1]; });
    var fmt = formatter(Math.max.apply(null, values.map(Math.abs)));
    var full = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

    function draw() {
      holder.replaceChildren();
      var width = Math.max(280, holder.clientWidth);
      var height = 260;
      var m = { top: 14, right: 18, bottom: 28, left: 52 };
      var x0 = points[0][0];
      var x1 = points[points.length - 1][0];
      var lo = Math.min(0, Math.min.apply(null, values));
      var hi = Math.max.apply(null, values);
      var step = niceStep((hi - lo) || 1, 4);
      lo = Math.floor(lo / step) * step;
      hi = Math.ceil(hi / step) * step || step;
      var px = function (x) { return m.left + (x1 === x0 ? 0.5 : (x - x0) / (x1 - x0)) * (width - m.left - m.right); };
      var py = function (y) { return m.top + (1 - (y - lo) / (hi - lo)) * (height - m.top - m.bottom); };

      var root = svg("svg", { width: width, height: height, viewBox: "0 0 " + width + " " + height, role: "img", tabindex: "0", "aria-label": (options.label || "Chart") + ". Use the arrow keys to read values." });
      var grid = svg("g", { class: "chart-grid" });
      for (var v = lo; v <= hi + step / 2; v += step) {
        var y = py(v);
        grid.append(svg("line", { x1: m.left, x2: width - m.right, y1: y, y2: y, class: v === lo ? "base" : "" }));
        var t = svg("text", { x: m.left - 8, y: y + 4, "text-anchor": "end" });
        t.textContent = fmt.format(v);
        grid.append(t);
      }
      // About six year labels, always including the first and last
      var span = x1 - x0;
      var every = Math.max(1, Math.ceil(span / 6));
      for (var yr = x0; yr <= x1; yr += every) {
        if (x1 - yr < every / 2 && yr !== x1) continue;
        var tx = svg("text", { x: px(yr), y: height - 8, "text-anchor": "middle" });
        tx.textContent = String(yr);
        grid.append(tx);
      }
      if ((x1 - x0) % every) {
        var last = svg("text", { x: px(x1), y: height - 8, "text-anchor": "middle" });
        last.textContent = String(x1);
        grid.append(last);
      }
      root.append(grid);

      // Gaps in the data break the line rather than bridging missing years
      var d = "";
      points.forEach(function (p, i) {
        var gap = i > 0 && p[0] - points[i - 1][0] > 1;
        d += (i === 0 || gap ? "M" : "L") + px(p[0]).toFixed(1) + " " + py(p[1]).toFixed(1);
      });
      root.append(svg("path", { d: d, class: "chart-line" }));
      // Years with no neighbour on either side would be invisible on the line, so draw them as dots
      points.forEach(function (p, i) {
        var joinedBefore = i > 0 && p[0] - points[i - 1][0] === 1;
        var joinedAfter = i < points.length - 1 && points[i + 1][0] - p[0] === 1;
        if (!joinedBefore && !joinedAfter) root.append(svg("circle", { cx: px(p[0]), cy: py(p[1]), r: 3.5, class: "chart-dot" }));
      });

      // Latest value labelled directly at the end of the line
      var lastPoint = points[points.length - 1];
      var endLabel = svg("text", { x: Math.min(px(lastPoint[0]), width - m.right) - 4, y: py(lastPoint[1]) - 10, "text-anchor": "end", class: "chart-end" });
      endLabel.textContent = fmt.format(lastPoint[1]) + " (" + lastPoint[0] + ")";
      root.append(endLabel);

      var cross = svg("line", { y1: m.top, y2: height - m.bottom, class: "chart-cross" });
      var marker = svg("circle", { r: 4.5, class: "chart-marker" });
      cross.style.display = marker.style.display = "none";
      root.append(cross, marker);
      var hit = svg("rect", { x: m.left, y: m.top, width: width - m.left - m.right, height: height - m.top - m.bottom, class: "chart-hit" });
      root.append(hit);
      holder.append(root);

      var current = -1;
      function show(i) {
        current = Math.max(0, Math.min(points.length - 1, i));
        var p = points[current];
        var cx = px(p[0]);
        var cy = py(p[1]);
        cross.setAttribute("x1", cx);
        cross.setAttribute("x2", cx);
        marker.setAttribute("cx", cx);
        marker.setAttribute("cy", cy);
        cross.style.display = marker.style.display = "";
        tooltip.replaceChildren();
        var strong = document.createElement("b");
        strong.textContent = full.format(p[1]) + (options.unit ? " " : "");
        var unit = document.createElement("span");
        unit.textContent = options.unit || "";
        var year = document.createElement("div");
        year.textContent = String(p[0]);
        tooltip.append(strong, unit, year);
        tooltip.style.left = Math.min(width - 150, Math.max(0, cx - 60)) + "px";
        tooltip.style.top = Math.max(0, cy - 64) + "px";
        tooltip.classList.add("show");
      }
      function hide() {
        cross.style.display = marker.style.display = "none";
        tooltip.classList.remove("show");
      }
      function nearest(clientX) {
        var box = root.getBoundingClientRect();
        var x = clientX - box.left;
        var best = 0;
        points.forEach(function (p, i) { if (Math.abs(px(p[0]) - x) < Math.abs(px(points[best][0]) - x)) best = i; });
        return best;
      }
      hit.addEventListener("pointermove", function (e) { show(nearest(e.clientX)); });
      hit.addEventListener("pointerleave", hide);
      root.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight") { show(current + 1); e.preventDefault(); }
        if (e.key === "ArrowLeft") { show(current < 0 ? points.length - 1 : current - 1); e.preventDefault(); }
        if (e.key === "Escape") hide();
      });
      root.addEventListener("blur", hide);
    }

    draw();
    var lastWidth = holder.clientWidth;
    new ResizeObserver(function () {
      if (Math.abs(holder.clientWidth - lastWidth) > 4) { lastWidth = holder.clientWidth; draw(); }
    }).observe(holder);
  }

  window.Kowari.lineChart = lineChart;
})();
