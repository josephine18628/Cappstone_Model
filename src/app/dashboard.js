// Dashboard: fill the tick bars and the real library numbers.
(function () {
  var K = window.Kowari;

  function drawTicks(row, on) {
    row.replaceChildren();
    for (var i = 0; i < 40; i++) {
      var tick = document.createElement("i");
      if (i < on) tick.className = "on";
      row.appendChild(tick);
    }
  }
  document.querySelectorAll("[data-ticks]").forEach(function (row) {
    drawTicks(row, Number(row.getAttribute("data-ticks")));
  });

  K.papers.loadLibrary().then(function (lib) {
    var count = lib.bookmarks.length;
    document.querySelector('[data-kpi="papers"]').textContent = String(count);
    drawTicks(document.querySelector('[data-ticks-for="papers"]'), Math.min(40, count));
    if (lib.collections.length) {
      document.querySelector('[data-kpi-note="papers"]').textContent = "In " + lib.collections.length + " collection" + (lib.collections.length === 1 ? "" : "s");
    }
    if (count > 0) {
      var step = document.querySelector('[data-step="research"]');
      step.classList.add("done");
      step.querySelector(".step-icon").innerHTML = K.icon("check");
      step.querySelector(".step-icon").removeAttribute("style");
      step.querySelector(".btn").outerHTML = '<span class="pill ok">Done</span>';
      document.querySelector("[data-progress]").style.width = "40%";
      document.querySelector("[data-progress-label]").textContent = "2 of 5";
    }
  }).catch(function () {});
})();
