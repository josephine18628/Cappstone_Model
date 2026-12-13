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

  var done = 1;
  function markDone(name) {
    var step = document.querySelector('[data-step="' + name + '"]');
    if (!step || step.classList.contains("done")) return;
    step.classList.add("done");
    step.querySelector(".step-icon").innerHTML = K.icon("check");
    step.querySelector(".step-icon").removeAttribute("style");
    step.querySelector(".btn").outerHTML = '<span class="pill ok">Done</span>';
    done++;
    document.querySelector("[data-progress]").style.width = done * 20 + "%";
    document.querySelector("[data-progress-label]").textContent = done + " of 5";
  }

  K.api("/api/team").then(function (team) {
    var people = 1 + team.members.length;
    document.querySelector('[data-kpi="team"]').textContent = String(people);
    drawTicks(document.querySelector('[data-ticks-for="team"]'), Math.min(40, people * 8));
    document.querySelector('[data-kpi-note="team"]').textContent = team.members.length
      ? "You and " + team.members.length + " teammate" + (team.members.length === 1 ? "" : "s")
      : team.invites.length ? team.invites.length + " invite" + (team.invites.length === 1 ? "" : "s") + " pending" : "Just you for now";
    if (team.members.length || team.invites.length) markDone("team");
  }).catch(function () {});

  K.papers.loadLibrary().then(function (lib) {
    var count = lib.bookmarks.length;
    document.querySelector('[data-kpi="papers"]').textContent = String(count);
    drawTicks(document.querySelector('[data-ticks-for="papers"]'), Math.min(40, count));
    if (lib.collections.length) {
      document.querySelector('[data-kpi-note="papers"]').textContent = "In " + lib.collections.length + " collection" + (lib.collections.length === 1 ? "" : "s");
    }
    if (count > 0) markDone("research");
  }).catch(function () {});
})();
