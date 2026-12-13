// Onboarding after signup: role, school (search the list, or add yours), studies, interests and goals.
(function () {
  var form = document.querySelector(".onboard-form form");
  var body = document.querySelector(".onboard-body");
  var alertBox = document.querySelector(".onboard-form .alert");
  var stepLabel = document.querySelector(".onboard-step");
  var backBtn = document.querySelector("[data-back]");
  var nextBtn = document.querySelector("[data-next]");
  var bars = document.querySelectorAll(".onboard-progress span");
  var next = new URLSearchParams(location.search).get("next");
  if (!next || !/^\/(?!\/)/.test(next)) next = "/dashboard";

  var state = { role: null, roleOther: "", school: null, country: null, programme: "", level: "", graduationYear: "", interests: [], stage: null, goals: [] };
  var countries = [];
  var step = 0;

  var ROLES = [
    ["student", "Undergraduate student", "Working on a capstone or final-year project"],
    ["postgraduate", "Postgraduate student", "Masters or PhD research"],
    ["supervisor", "Supervisor or lecturer", "Guiding students' projects"],
    ["researcher", "Researcher", "Academic or industry research"],
    ["other", "Something else", "Tell us what you do"],
  ];
  var LEVELS = ["Year 1", "Year 2", "Year 3", "Final year", "Masters", "PhD", "Graduated"];
  var INTERESTS = ["AI & machine learning", "Data science", "Web development", "Mobile apps", "Cybersecurity", "Health", "Education", "Agriculture", "Fintech", "Climate & energy", "Robotics & IoT", "Social impact", "Business", "Design & HCI", "Blockchain", "Natural language processing", "Computer vision", "Public policy"];
  var STAGES = [
    ["exploring", "Exploring ideas"], ["idea", "I have an idea"], ["proposal", "Writing my proposal"], ["building", "Building or researching"],
    ["writing", "Writing my report"], ["done", "Finished"], ["none", "Not doing a capstone"],
  ];
  var GOALS = [
    ["papers", "Find research papers"], ["datasets", "Find datasets"], ["ideas", "Shape a project idea"], ["writing", "Write my proposal or report"],
    ["diagrams", "Make diagrams"], ["team", "Work with my team"], ["milestones", "Plan milestones"],
  ];
  var PANEL = [
    ["Let's set Kowari up <span class='serif'>for you</span>.", "A few questions so we can suggest the right papers, datasets and templates."],
    ["Find your <span class='serif'>school</span>.", "We list over 10,000 universities. If yours is missing, add it and classmates will find it too."],
    ["What are you <span class='serif'>curious</span> about?", "Your interests shape the papers and datasets we put in front of you."],
    ["Where are you <span class='serif'>right now</span>?", "We'll point you to the tools that help most at this stage."],
  ];

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.append(c); });
    return node;
  }
  async function api(path, options) {
    var res = await fetch(path, Object.assign({ credentials: "same-origin", headers: { "Content-Type": "application/json" } }, options || {}));
    if (res.status === 401) { location.replace("/login"); throw new Error("Please log in again."); }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  }
  function showError(message) {
    alertBox.textContent = message || "";
    alertBox.classList.toggle("show", Boolean(message));
  }
  function choice(name, value, label, hint, checked, type, onChange) {
    var input = el("input", { type: type || "radio", name: name, value: value });
    input.checked = checked;
    input.addEventListener("change", onChange);
    return el("label", { class: "onboard-choice" }, [input, el("span", {}, [el("b", { text: label }), hint ? el("small", { text: hint }) : null])]);
  }
  function chip(label, on, toggle) {
    var b = el("button", { type: "button", class: "chip" + (on ? " on" : ""), "aria-pressed": String(on), text: label });
    b.addEventListener("click", function () { toggle(); var now = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(now)); b.classList.toggle("on", now); });
    return b;
  }
  function field(label, input, hint) {
    return el("label", { class: "field" }, [el("span", { class: "field-label", text: label }), input, hint ? el("span", { class: "hint", text: hint }) : null]);
  }
  function textInput(value, placeholder, onInput, extra) {
    var input = el("input", Object.assign({ type: "text", placeholder: placeholder, maxlength: "100" }, extra || {}));
    input.value = value || "";
    input.addEventListener("input", function () { onInput(input.value); });
    return el("span", { class: "input" }, [input]);
  }

  // ---------- Steps ----------
  function stepRole() {
    var other = textInput(state.roleOther, "e.g. Teaching assistant, alumni, founder", function (v) { state.roleOther = v; }, { maxlength: "60" });
    other.hidden = state.role !== "other";
    return [
      el("h1", { text: "What best describes you?" }),
      el("div", { class: "onboard-choices", role: "radiogroup" }, ROLES.map(function (r) {
        return choice("role", r[0], r[1], r[2], state.role === r[0], "radio", function () { state.role = r[0]; other.hidden = r[0] !== "other"; if (r[0] === "other") other.querySelector("input").focus(); });
      })),
      other,
    ];
  }

  function stepSchool() {
    var staff = state.role === "supervisor" || state.role === "researcher";
    var countrySelect = el("select", { "aria-label": "Country" }, [el("option", { value: "", text: "Any country" })].concat(countries.map(function (c) {
      var o = el("option", { value: c.code, text: c.name });
      if (c.code === state.country) o.selected = true;
      return o;
    })));
    countrySelect.addEventListener("change", function () { state.country = countrySelect.value || null; search(); });
    var query = el("input", { type: "search", placeholder: "Start typing your school's name", autocomplete: "off", "aria-label": "School", maxlength: "150" });
    var searchBox = el("span", { class: "input" }, [query]);
    var results = el("div", { class: "school-results", role: "listbox", "aria-label": "Schools" });
    var picked = el("div", { class: "school-picked" });
    var timer = null;

    function showPicked() {
      picked.replaceChildren();
      searchBox.hidden = Boolean(state.school);
      if (!state.school) { picked.hidden = true; return; }
      picked.hidden = false;
      picked.append(el("span", {}, [el("b", { text: state.school.name }), el("small", { text: state.school.country || "" })]),
        el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Change", onclick: function () { state.school = null; showPicked(); query.focus(); } }));
    }
    async function search() {
      var q = query.value.trim();
      results.replaceChildren();
      if (q.length < 2) return;
      try {
        var data = await api("/api/schools?q=" + encodeURIComponent(q) + "&country=" + encodeURIComponent(state.country || ""));
        if (query.value.trim() !== q) return;
        results.replaceChildren();
        data.schools.forEach(function (s) {
          results.append(el("button", { type: "button", role: "option", class: "school-option", onclick: function () { state.school = s; query.value = ""; results.replaceChildren(); showPicked(); } },
            [el("b", { text: s.name }), el("small", { text: [s.country, s.added ? "added by Kowari users" : null].filter(Boolean).join(" · ") })]));
        });
        // Offer "Add" only when nothing listed already contains what was typed, to avoid duplicates
        var listed = data.schools.some(function (s) { return s.name.toLowerCase().indexOf(q.toLowerCase()) > -1; });
        if (!listed && q.length >= 3) {
          results.append(el("button", { type: "button", class: "school-option add", onclick: async function () {
            try {
              var res = await api("/api/schools", { method: "POST", body: JSON.stringify({ name: q, countryCode: state.country }) });
              state.school = res.school; query.value = ""; results.replaceChildren(); showPicked();
            } catch (err) { showError(err.message); }
          } }, [el("b", { text: "Add “" + q + "”" }), el("small", { text: state.country ? "Not listed? We'll add it for " + (countries.find(function (c) { return c.code === state.country; }) || {}).name : "Choose your country first so others can find it" })]));
        }
      } catch (err) { showError(err.message); }
    }
    query.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(search, 200); });
    showPicked();

    var year = new Date().getFullYear();
    var years = el("select", { "aria-label": "Expected graduation year" }, [el("option", { value: "", text: "Year" })].concat(
      Array.from({ length: 9 }, function (_, i) { var y = year - 1 + i; var o = el("option", { value: String(y), text: String(y) }); if (String(state.graduationYear) === String(y)) o.selected = true; return o; })));
    years.addEventListener("change", function () { state.graduationYear = years.value; });
    var levels = el("select", { "aria-label": "Level" }, [el("option", { value: "", text: "Level" })].concat(LEVELS.map(function (l) { var o = el("option", { value: l, text: l }); if (state.level === l) o.selected = true; return o; })));
    levels.addEventListener("change", function () { state.level = levels.value; });

    return [
      el("h1", { text: staff ? "Where do you work?" : "Where do you study?" }),
      field("Country", el("span", { class: "input select" }, [countrySelect])),
      field(staff ? "University or institution" : "School", el("div", { class: "school-search" }, [searchBox, results, picked])),
      field(staff ? "Department" : "Programme or major", textInput(state.programme, staff ? "e.g. Computer Science & Information Systems" : "e.g. B.Sc. Computer Science", function (v) { state.programme = v; })),
      staff || state.role === "other" ? null : el("div", { class: "field-row" }, [field("Level", el("span", { class: "input select" }, [levels])), field("Graduating", el("span", { class: "input select" }, [years]))]),
    ];
  }

  function stepInterests() {
    var chips = el("div", { class: "chips" });
    function draw() {
      chips.replaceChildren.apply(chips, INTERESTS.concat(state.interests.filter(function (i) { return INTERESTS.indexOf(i) === -1; })).map(function (i) {
        return chip(i, state.interests.indexOf(i) > -1, function () {
          var at = state.interests.indexOf(i);
          if (at > -1) state.interests.splice(at, 1); else state.interests.push(i);
        });
      }));
    }
    draw();
    var custom = el("input", { type: "text", placeholder: "Add your own and press Enter", maxlength: "40", "aria-label": "Add an interest" });
    custom.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      var v = custom.value.trim();
      if (v && state.interests.indexOf(v) === -1 && state.interests.length < 15) { state.interests.push(v); draw(); }
      custom.value = "";
    });
    return [el("h1", { text: "What topics interest you?" }), el("p", { class: "sub", text: "Pick as many as you like." }), chips, el("span", { class: "input" }, [custom])];
  }

  function stepGoals() {
    var student = state.role === "student" || state.role === "postgraduate";
    return [
      el("h1", { text: student ? "Where are you in your project?" : "How will you use Kowari?" }),
      student ? el("div", { class: "onboard-choices compact", role: "radiogroup" }, STAGES.map(function (s) {
        return choice("stage", s[0], s[1], null, state.stage === s[0], "radio", function () { state.stage = s[0]; });
      })) : null,
      el("p", { class: "field-label onboard-sub", text: "What would you like help with?" }),
      el("div", { class: "chips" }, GOALS.map(function (g) {
        return chip(g[1], state.goals.indexOf(g[0]) > -1, function () {
          var at = state.goals.indexOf(g[0]);
          if (at > -1) state.goals.splice(at, 1); else state.goals.push(g[0]);
        });
      })),
    ];
  }

  var STEPS = [stepRole, stepSchool, stepInterests, stepGoals];
  function render() {
    showError("");
    body.replaceChildren.apply(body, STEPS[step]().filter(Boolean));
    stepLabel.textContent = "Step " + (step + 1) + " of " + STEPS.length;
    bars.forEach(function (b, i) { b.classList.toggle("on", i <= step); });
    backBtn.hidden = step === 0;
    nextBtn.textContent = step === STEPS.length - 1 ? "Finish" : "Continue";
    document.querySelector("[data-panel-quote]").innerHTML = PANEL[step][0];
    document.querySelector("[data-panel-who]").textContent = PANEL[step][1];
    var first = body.querySelector("input:not([type=radio]):not([hidden]), input[type=radio]:checked, input[type=radio]");
    if (first) first.focus({ preventScroll: true });
  }

  function validate() {
    if (step === 0 && !state.role) return "Choose what best describes you.";
    if (step === 0 && state.role === "other" && !state.roleOther.trim()) return "Tell us what you do.";
    if (step === 1 && !state.school) return "Choose your school, or add it if it isn't listed.";
    if (step === 2 && !state.interests.length) return "Pick at least one topic.";
    return "";
  }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    var problem = validate();
    if (problem) return showError(problem);
    if (step < STEPS.length - 1) { step++; return render(); }
    nextBtn.disabled = true;
    try {
      await api("/api/onboarding", { method: "PUT", body: JSON.stringify({
        role: state.role, roleOther: state.roleOther, schoolId: state.school ? state.school.id : null, programme: state.programme,
        level: state.level, graduationYear: state.graduationYear || null, interests: state.interests, stage: state.stage, goals: state.goals,
      }) });
      location.replace(next);
    } catch (err) {
      showError(err.message);
      nextBtn.disabled = false;
    }
  });
  backBtn.addEventListener("click", function () { if (step > 0) { step--; render(); } });
  document.querySelector("[data-logout]").addEventListener("click", function () {
    fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).finally(function () { location.replace("/login"); });
  });

  Promise.all([api("/api/schools/countries"), api("/api/onboarding")]).then(function (res) {
    countries = res[0].countries;
    state.country = res[0].suggested;
    var p = res[1].profile;
    if (p) Object.assign(state, { role: p.role, roleOther: p.roleOther || "", school: p.school, programme: p.programme || "", level: p.level || "", graduationYear: p.graduationYear || "", interests: p.interests, stage: p.stage, goals: p.goals });
    if (state.school && state.school.countryCode) state.country = state.school.countryCode;
    render();
  }).catch(function (err) { showError(err.message); render(); });
})();
