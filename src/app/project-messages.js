// Project messages: a conversation for the project team with @mentions, #task references, replies,
// emoji reactions, an emoji picker and :shortcode: suggestions. Messages arrive by short polling
// (every few seconds while the tab is open), and the tab shows unread and @mention badges otherwise.
(function () {
  var K = window.Kowari;
  var el = K.el;

  // ---------- emoji ----------
  // [emoji, name and keywords]; categories keep the picker browsable
  var EMOJI = {
    "Smileys": "😀 grinning smile happy|😃 smiley happy|😄 smile joy|😁 grin beam|😆 laughing|😅 sweat smile relief|🤣 rofl rolling laughing|😂 joy tears laughing lol|🙂 slight smile|🙃 upside down|😉 wink|😊 blush happy|😇 innocent halo|🥰 love hearts|😍 heart eyes love|🤩 star struck wow|😘 kiss|😋 yum delicious|😛 tongue|😜 wink tongue crazy|🤪 zany|🤗 hug|🤭 oops giggle|🤫 shush quiet|🤔 thinking hmm|🤐 zipper quiet|🤨 raised eyebrow sceptical|😐 neutral|😑 expressionless|😶 no mouth|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace awkward|😌 relieved|😔 pensive sad|😪 sleepy|😴 sleeping tired|😷 mask sick|🤒 thermometer ill|🤯 mind blown exploding|🥳 party celebrate|😎 cool sunglasses|🤓 nerd geek study|🧐 monocle curious|😕 confused|😟 worried|🙁 frown|😮 open mouth wow|😲 astonished shocked|🥺 pleading puppy eyes|😢 cry sad|😭 sob crying|😱 scream fear|😖 confounded|😣 persevere|😞 disappointed|😓 sweat downcast|😩 weary|😫 tired|🥱 yawn bored|😤 triumph huff|😡 angry rage|🤬 cursing|💀 skull dead lol|👻 ghost|🤖 robot bot ai|😺 cat smile|🙈 see no evil monkey|🙉 hear no evil|🙊 speak no evil",
    "Gestures": "👍 thumbs up yes ok agree +1|👎 thumbs down no -1|👌 ok perfect|🤌 pinched fingers|✌️ victory peace|🤞 fingers crossed luck hope|🤟 love you|🤘 rock on|🤙 call me|👈 point left|👉 point right|👆 point up|👇 point down|☝️ index up|✋ raised hand stop|🖐️ hand|🖖 vulcan|👋 wave hello hi bye|👏 clap applause well done|🙌 raising hands celebrate yay|👐 open hands|🤲 palms up|🤝 handshake deal agree|🙏 pray thanks please|✍️ writing|💪 muscle strong flex|🧠 brain smart think|👀 eyes looking watching|👁️ eye|🫡 salute|🫶 heart hands|🙋 raising hand question me|🤷 shrug dunno|🤦 facepalm|🙆 ok gesture|🙅 no gesture|💁 tipping hand|🧑‍💻 technologist coder developer|👩‍🎓 student graduate|👨‍🏫 teacher|🧑‍🔬 scientist researcher|🏃 running|🚶 walking",
    "Hearts": "❤️ heart love red|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 heart arrow|💝 heart ribbon gift|💯 hundred perfect 100|💢 anger|💥 boom collision|💫 dizzy|💦 sweat drops|💨 dash fast|🕳️ hole|💬 speech bubble chat comment|👁️‍🗨️ eye speech|🗨️ speech|💭 thought bubble idea|💤 zzz sleep",
    "Celebrate": "🎉 party popper tada celebrate congrats|🎊 confetti|🎈 balloon|🎂 birthday cake|🎁 gift present|🏆 trophy win award|🥇 gold medal first|🥈 silver second|🥉 bronze third|🏅 medal|🎖️ military medal|⭐ star|🌟 glowing star|✨ sparkles magic new|🔥 fire lit hot streak|⚡ zap lightning fast|🎯 target goal bullseye|🚀 rocket launch ship|🎓 graduation cap degree|🎶 music|🎵 note|🎤 microphone present talk|📣 megaphone announce|🔔 bell notify|🥂 cheers toast|🍾 champagne",
    "Work": "✅ check done tick yes complete|☑️ ballot check|✔️ check mark|❌ cross no wrong|❎ cross mark|⚠️ warning caution|🚧 construction wip in progress|⛔ no entry blocked|🛑 stop|❗ exclamation important|❓ question|❔ white question|‼️ double exclamation|⏰ alarm deadline|⏳ hourglass waiting|⌛ hourglass done time|📅 calendar date|🗓️ spiral calendar schedule|📌 pin pinned|📍 location pin|📎 paperclip attach|🔗 link|📝 memo notes write|📄 page document|📑 bookmark tabs|📚 books reading study library|📖 open book read|🗂️ dividers files|📁 folder|📂 open folder|🗃️ card file box|📊 bar chart stats data|📈 chart up growth increase|📉 chart down decrease|🧮 abacus|🧪 test tube experiment|🔬 microscope research|🔭 telescope|💡 bulb idea|🔍 search magnifier find|🔎 search right|🔑 key|🔒 lock private|🔓 unlock|🛠️ tools fix|🔧 wrench fix|⚙️ gear settings|💻 laptop computer code|🖥️ desktop|⌨️ keyboard|🖱️ mouse|📱 phone mobile|☎️ telephone call|📧 email|✉️ envelope mail|📮 postbox|📦 package box ship|🗳️ ballot vote|✏️ pencil edit|🖊️ pen|🖍️ crayon|📏 ruler|📐 triangle ruler|✂️ scissors cut|🧾 receipt|💰 money bag|💵 dollar|💳 card|🏫 school|🏛️ university institution|🏢 office building|🧑‍🤝‍🧑 people team|👥 people team group|🗣️ speaking|🎧 headphones listen|🎙️ studio mic podcast record|📹 video camera|📸 camera photo|🖼️ picture image|🌐 globe web internet|☁️ cloud|🐛 bug|🧩 puzzle piece|♻️ recycle|🔄 refresh repeat|➡️ right arrow next|⬅️ left arrow back|⬆️ up arrow|⬇️ down arrow|🔝 top|🆕 new|🆗 ok button|🆙 up|🔜 soon|🔚 end",
    "Nature": "🌍 earth africa world|🌎 earth americas|🌏 earth asia|☀️ sun sunny|🌤️ sun cloud|⛅ partly cloudy|🌧️ rain|⛈️ storm|🌈 rainbow|❄️ snowflake cold|🌊 wave ocean|🌱 seedling grow start|🌿 herb|🍀 four leaf clover luck|🌳 tree|🌴 palm tree|🌵 cactus|🌻 sunflower|🌸 cherry blossom|🌹 rose|🍃 leaves|🐶 dog|🐱 cat|🦁 lion|🐘 elephant|🦅 eagle|🐢 turtle slow|🐌 snail slow|🦋 butterfly|🐝 bee busy|☕ coffee|🍵 tea|🥤 drink|🍕 pizza|🍔 burger|🍟 fries|🍩 doughnut|🍪 cookie|🍫 chocolate|🍉 watermelon|🍌 banana|🍍 pineapple|🥭 mango|🍚 rice jollof|🍲 stew pot food|🥘 pan food|🌶️ pepper hot spicy",
    "Flags": "🇬🇭 ghana flag|🇳🇬 nigeria flag|🇰🇪 kenya flag|🇿🇦 south africa flag|🇷🇼 rwanda flag|🇺🇬 uganda flag|🇹🇿 tanzania flag|🇪🇹 ethiopia flag|🇸🇳 senegal flag|🇨🇮 cote divoire ivory coast flag|🇨🇲 cameroon flag|🇪🇬 egypt flag|🇲🇦 morocco flag|🇬🇧 uk flag|🇺🇸 usa flag|🇨🇦 canada flag|🇩🇪 germany flag|🇫🇷 france flag|🇮🇳 india flag|🇨🇳 china flag|🏳️ white flag|🏁 chequered flag finish|🚩 red flag",
  };
  var ALL = [];
  Object.keys(EMOJI).forEach(function (cat) { EMOJI[cat].split("|").forEach(function (e) { var i = e.indexOf(" "); ALL.push({ e: e.slice(0, i), k: e.slice(i + 1), cat: cat }); }); });
  var QUICK = ["👍", "❤️", "😂", "🎉", "👀", "✅"];
  function recent() { try { return JSON.parse(localStorage.getItem("kowari-emoji") || "[]"); } catch (e) { return []; } }
  function remember(e) { try { var r = recent().filter(function (x) { return x !== e; }); r.unshift(e); localStorage.setItem("kowari-emoji", JSON.stringify(r.slice(0, 16))); } catch (err) {} }
  function searchEmoji(q, limit) {
    q = q.toLowerCase();
    var starts = ALL.filter(function (x) { return x.k.split(" ").some(function (w) { return w.indexOf(q) === 0; }); });
    var contains = ALL.filter(function (x) { return starts.indexOf(x) < 0 && x.k.indexOf(q) > -1; });
    return starts.concat(contains).slice(0, limit || 60);
  }

  var picker = null;
  function closePicker() { if (picker) { picker.remove(); picker = null; document.removeEventListener("pointerdown", pickerOutside, true); } }
  function pickerOutside(e) { if (picker && !picker.contains(e.target) && !(picker._anchor && picker._anchor.contains(e.target))) closePicker(); }
  function openPicker(anchor, onPick) {
    if (picker && picker._anchor === anchor) return closePicker();
    closePicker();
    var search = el("input", { type: "search", class: "ep-search", placeholder: "Search emoji", "aria-label": "Search emoji" });
    var grid = el("div", { class: "ep-grid", role: "listbox", "aria-label": "Emoji" });
    var tabs = el("div", { class: "ep-tabs", role: "tablist" });
    var cats = ["Recent"].concat(Object.keys(EMOJI));
    var icons = { Recent: "🕘", Smileys: "😀", Gestures: "👍", Hearts: "❤️", Celebrate: "🎉", Work: "✅", Nature: "🌍", Flags: "🇬🇭" };
    var cat = recent().length ? "Recent" : "Smileys";
    function draw() {
      var q = search.value.trim();
      var list = q ? searchEmoji(q, 120) : cat === "Recent" ? recent().map(function (e) { return { e: e, k: (ALL.filter(function (x) { return x.e === e; })[0] || {}).k || "" }; }) : ALL.filter(function (x) { return x.cat === cat; });
      grid.replaceChildren.apply(grid, list.length ? list.map(function (x) {
        var b = el("button", { type: "button", class: "ep-emoji", title: x.k ? ":" + x.k.split(" ")[0] + ":" : "", "aria-label": x.k.split(" ").slice(0, 2).join(" ") || x.e, text: x.e });
        b.addEventListener("click", function () { remember(x.e); onPick(x.e); closePicker(); });
        return b;
      }) : [el("p", { class: "muted small", text: q ? "No emoji match “" + q + "”" : "Emoji you use show up here." })]);
      tabs.replaceChildren.apply(tabs, cats.map(function (c) {
        var b = el("button", { type: "button", role: "tab", class: "ep-tab" + (c === cat && !q ? " on" : ""), "aria-selected": String(c === cat && !q), title: c, text: icons[c] });
        b.addEventListener("click", function () { cat = c; search.value = ""; draw(); });
        return b;
      }));
    }
    search.addEventListener("input", draw);
    search.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.stopPropagation(); closePicker(); }
      if (e.key === "Enter") { e.preventDefault(); var first = grid.querySelector(".ep-emoji"); if (first) first.click(); }
    });
    picker = el("div", { class: "ep-pop", role: "dialog", "aria-label": "Emoji picker" }, [search, tabs, grid]);
    picker._anchor = anchor;
    document.body.append(picker);
    draw();
    var a = anchor.getBoundingClientRect();
    var top = a.top - picker.offsetHeight - 8;
    if (top < 8) top = a.bottom + 8;
    picker.style.top = top + "px";
    picker.style.left = Math.min(Math.max(8, a.right - picker.offsetWidth), window.innerWidth - picker.offsetWidth - 8) + "px";
    search.focus();
    setTimeout(function () { document.addEventListener("pointerdown", pickerOutside, true); });
  }

  // ---------- rendering message text ----------
  var TOKEN = /@\[([^\]\n]{1,80})\]\(([^)\s]{3,254})\)|#\[([^\]\n]{1,200})\]\(([\w-]{8,64})\)|(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])/g;
  function renderBody(body, ctx, me) {
    var out = [];
    var lines = body.split("\n");
    lines.forEach(function (line, li) {
      var last = 0, m;
      TOKEN.lastIndex = 0;
      while ((m = TOKEN.exec(line))) {
        if (m.index > last) out.push(document.createTextNode(line.slice(last, m.index)));
        if (m[1]) out.push(el("span", { class: "mention" + (m[2] === me ? " me" : ""), title: m[2], text: "@" + m[1] }));
        else if (m[3]) {
          var t = ctx.findTask(m[4]);
          var chip = el("button", { type: "button", class: "task-ref" + (t ? "" : " gone"), title: t ? "Open task" : "This task was deleted" }, [t ? ctx.statusDot(t.status) : null, el("span", { text: (t ? t.title : m[3]) })]);
          if (t) (function (id) { chip.addEventListener("click", function () { ctx.openTask(id); }); })(m[4]);
          out.push(chip);
        } else out.push(el("a", { href: m[5], target: "_blank", rel: "noopener noreferrer", text: m[5].length > 60 ? m[5].slice(0, 57) + "…" : m[5] }));
        last = m.index + m[0].length;
      }
      if (last < line.length) out.push(document.createTextNode(line.slice(last)));
      if (li < lines.length - 1) out.push(el("br"));
    });
    return out;
  }
  var EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[‍️\u{1f3fb}-\u{1f3ff}\s])+$/u;
  function emojiOnly(body) { return EMOJI_ONLY.test(body) && Array.from(body.replace(/\s/g, "")).filter(function (c) { return /\p{Extended_Pictographic}/u.test(c); }).length <= 3; }

  // Tokens ⇄ what the person sees while typing
  function toDisplay(body, picked) {
    return body.replace(/@\[([^\]\n]{1,80})\]\(([^)\s]{3,254})\)/g, function (all, name, email) { picked.push({ text: "@" + name, token: all }); return "@" + name; })
      .replace(/#\[([^\]\n]{1,200})\]\(([\w-]{8,64})\)/g, function (all, title) { picked.push({ text: "#" + title, token: all }); return "#" + title; });
  }
  function toTokens(text, picked) {
    picked.slice().sort(function (a, b) { return b.text.length - a.text.length; }).forEach(function (p) { text = text.split(p.text).join(p.token); });
    return text;
  }

  // ---------- the view ----------
  var S = null; // live state while the tab is open
  var watchTimer = null;

  function api(path, opts) { return K.api(path, opts); }

  function view(ctx) {
    var pid = ctx.projectId();
    if (S && S.pid !== pid) S = null;
    var root = el("div", { class: "msg-layout" });
    var list = el("div", { class: "msg-list", role: "log", "aria-live": "polite", "aria-label": "Messages" });
    var jump = el("button", { type: "button", class: "msg-jump", hidden: true, text: "New messages ↓" });
    jump.addEventListener("click", function () { list.scrollTop = list.scrollHeight; jump.hidden = true; });
    var composer = buildComposer(ctx);
    var side = el("aside", { class: "msg-side" });
    root.append(el("section", { class: "msg-main" }, [list, jump, composer.el]), side);
    S = S || { pid: pid, messages: [], people: [], tasks: [], loaded: false, since: 0, replyTo: null, editing: null, lastReadAt: 0, more: false };
    S.list = list; S.jump = jump; S.side = side; S.ctx = ctx; S.composer = composer;
    list.addEventListener("scroll", function () { if (nearBottom()) jump.hidden = true; });
    if (!S.loaded) {
      list.append(el("p", { class: "muted loading-line msg-loading", text: "Loading messages…" }));
      api("/api/projects/" + encodeURIComponent(pid) + "/messages").then(function (d) {
        if (!S || S.pid !== pid) return;
        S.messages = d.messages; S.people = d.people; S.tasks = d.tasks; S.more = d.more;
        S.lastReadAt = d.lastReadAt; S.firstUnreadAt = d.unread ? d.lastReadAt : null;
        S.since = d.now - 2000; S.loaded = true;
        paint(true);
        markRead();
      }).catch(function (err) { list.replaceChildren(el("p", { class: "muted", text: err.message })); });
    } else paint(true);
    startPolling();
    setTimeout(function () { fitToScreen(); composer.input.focus({ preventScroll: true }); }, 0);
    return root;
  }

  // The conversation fills exactly what's left of the screen below the tabs, so the composer is
  // always in view (desktop, tablet and phone; dvh follows mobile toolbars and keyboards)
  function fitToScreen() {
    if (!S || !S.list || !document.body.contains(S.list)) return;
    var layout = S.list.closest(".msg-layout");
    window.scrollTo(0, 0);
    var top = layout.getBoundingClientRect().top;
    layout.style.setProperty("--msg-top", Math.max(0, Math.round(top + 12)) + "px");
    if (nearBottom() || !S.scrolled) S.list.scrollTop = S.list.scrollHeight;
  }
  window.addEventListener("resize", fitToScreen);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", fitToScreen);

  function nearBottom() { return S.list.scrollHeight - S.list.scrollTop - S.list.clientHeight < 80; }

  function dayLabel(ms) {
    var d = new Date(ms); var t = new Date();
    var same = function (a, b) { return a.toDateString() === b.toDateString(); };
    var y = new Date(); y.setDate(t.getDate() - 1);
    if (same(d, t)) return "Today";
    if (same(d, y)) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === t.getFullYear() ? undefined : "numeric" });
  }
  var time = function (ms) { return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); };

  function paint(toBottom) {
    if (!S || !S.list) return;
    var ctx = S.ctx;
    var stick = toBottom || nearBottom();
    var prevHeight = S.list.scrollHeight, prevTop = S.list.scrollTop;
    var nodes = [];
    if (S.more) {
      var older = el("button", { type: "button", class: "btn btn-ghost btn-sm msg-older", text: "Load earlier messages" });
      older.addEventListener("click", loadOlder);
      nodes.push(older);
    }
    if (!S.messages.length) {
      nodes.push(el("div", { class: "msg-empty" }, [
        el("span", { class: "msg-empty-icon", html: K.icon("chat") }),
        el("b", { text: "Start the conversation" }),
        el("p", { class: "muted", text: "Talk with your team here. Type @ to mention someone, # to link a task, and : for emoji." }),
      ]));
    }
    var lastDay = null, prev = null, unreadShown = false;
    S.messages.forEach(function (m) {
      var day = new Date(m.createdAt).toDateString();
      if (day !== lastDay) { nodes.push(el("div", { class: "msg-day", role: "separator" }, [el("span", { text: dayLabel(m.createdAt) })])); lastDay = day; prev = null; }
      if (!unreadShown && S.firstUnreadAt !== null && S.firstUnreadAt !== undefined && m.createdAt > S.firstUnreadAt && !m.mine) {
        nodes.push(el("div", { class: "msg-new", role: "separator" }, [el("span", { text: "New" })]));
        unreadShown = true; prev = null;
      }
      var grouped = prev && prev.author.email === m.author.email && !m.replyTo && m.createdAt - prev.createdAt < 5 * 60000 && !prev.deleted && !m.deleted && (prev.agent || null) === (m.agent || null);
      nodes.push(messageEl(m, grouped, ctx));
      prev = m;
    });
    S.list.replaceChildren.apply(S.list, nodes);
    if (stick) S.list.scrollTop = S.list.scrollHeight;
    else if (S.loadingOlder) { S.list.scrollTop = S.list.scrollHeight - prevHeight + prevTop; S.loadingOlder = false; }
    else S.list.scrollTop = prevTop;
    drawSide();
  }

  function messageEl(m, grouped, ctx) {
    var me = ctx.state.me.email;
    var owner = ctx.state.work && ctx.state.work.project.role === "owner";
    if (m.deleted) return el("div", { class: "msg deleted" + (grouped ? " grouped" : ""), "data-id": m.id }, [el("div", { class: "msg-gutter" }), el("div", { class: "msg-body" }, [el("p", { class: "msg-text muted", text: "This message was deleted." })])]);
    var react = function (emoji) {
      api("/api/messages/" + encodeURIComponent(m.id) + "/reactions", { method: "POST", body: { emoji: emoji } }).then(poll).catch(function (err) { K.toast(err.message); });
      // Show it at once
      var r = m.reactions.filter(function (x) { return x.emoji === emoji; })[0];
      if (r) { r.count += r.mine ? -1 : 1; r.mine = !r.mine; if (!r.count) m.reactions = m.reactions.filter(function (x) { return x !== r; }); }
      else m.reactions.push({ emoji: emoji, count: 1, mine: true, names: [ctx.state.me.name] });
      paint();
    };
    var actions = el("div", { class: "msg-actions", role: "toolbar", "aria-label": "Message actions" }, QUICK.slice(0, 4).map(function (e) {
      return el("button", { type: "button", class: "msg-act emoji", title: "React " + e, "aria-label": "React with " + e, text: e, onclick: function () { remember(e); react(e); } });
    }).concat([
      (function () { var b = el("button", { type: "button", class: "msg-act", title: "Add reaction", "aria-label": "Add reaction", html: K.icon("smile") }); b.addEventListener("click", function () { openPicker(b, react); }); return b; })(),
      el("button", { type: "button", class: "msg-act", title: "Reply", "aria-label": "Reply", html: K.icon("reply"), onclick: function () { S.composer.reply(m); } }),
      m.mine ? el("button", { type: "button", class: "msg-act", title: "Edit", "aria-label": "Edit", html: K.icon("edit"), onclick: function () { S.composer.edit(m); } }) : null,
      el("button", { type: "button", class: "msg-act", title: "Copy text", "aria-label": "Copy text", html: K.icon("copy"), onclick: function () { navigator.clipboard.writeText(toDisplay(m.body, [])).then(function () { K.toast("Copied"); }); } }),
      m.mine || owner ? (function () {
        var b = el("button", { type: "button", class: "msg-act danger", title: "Delete", "aria-label": "Delete message", html: K.icon("trash") });
        b.addEventListener("click", function () {
          if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.classList.add("sure"); b.title = "Click again to delete"; setTimeout(function () { b.dataset.sure = ""; b.classList.remove("sure"); }, 3000); return; }
          m.deleted = true; m.body = ""; paint();
          api("/api/messages/" + encodeURIComponent(m.id), { method: "DELETE" }).then(poll).catch(function (err) { K.toast(err.message); });
        });
        return b;
      })() : null,
    ]));
    var big = emojiOnly(m.body);
    var head = grouped ? null : el("div", { class: "msg-head" }, [
      el("b", { text: m.author.name }),
      m.agent ? el("span", { class: "msg-agent", title: "Sent by an agent on " + m.author.name + "'s behalf" }, [window.KowariAgents ? window.KowariAgents.tile(m.agent, 14) : null, "via " + m.agent]) : null,
      el("time", { class: "muted small", datetime: new Date(m.createdAt).toISOString(), title: new Date(m.createdAt).toLocaleString(), text: time(m.createdAt) }),
    ]);
    var body = el("div", { class: "msg-body" }, [
      head,
      m.replyTo ? (function () {
        var q = el("button", { type: "button", class: "msg-quote", title: "Go to the original message" }, [el("span", { html: K.icon("reply") }), el("b", { text: m.replyTo.name }), el("span", { text: m.replyTo.excerpt })]);
        q.addEventListener("click", function () { var t = S.list.querySelector('[data-id="' + m.replyTo.id + '"]'); if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); t.classList.add("flash"); setTimeout(function () { t.classList.remove("flash"); }, 1400); } });
        return q;
      })() : null,
      el("p", { class: "msg-text" + (big ? " big" : "") }, renderBody(m.body, S.ctx, me).concat(m.editedAt ? [el("span", { class: "msg-edited", title: "Edited " + new Date(m.editedAt).toLocaleString(), text: " (edited)" })] : [])),
      m.reactions.length ? el("div", { class: "msg-reactions" }, m.reactions.map(function (r) {
        return el("button", { type: "button", class: "reaction" + (r.mine ? " mine" : ""), "aria-pressed": String(r.mine), title: r.names.join(", ") + " reacted with " + r.emoji, onclick: function () { react(r.emoji); } }, [el("span", { text: r.emoji }), el("b", { text: String(r.count) })]);
      }).concat([(function () { var b = el("button", { type: "button", class: "reaction add", "aria-label": "Add reaction", html: K.icon("smile") }); b.addEventListener("click", function () { openPicker(b, react); }); return b; })()])) : null,
    ]);
    return el("div", { class: "msg" + (grouped ? " grouped" : "") + (m.mentionsMe ? " mentions-me" : "") + (m.mine ? " mine" : ""), "data-id": m.id }, [
      el("div", { class: "msg-gutter" }, [grouped ? el("time", { class: "msg-time-hover", text: time(m.createdAt) }) : K.avatarEl(m.author.avatar, m.author.name, "sm")]),
      body, actions,
    ]);
  }

  function drawSide() {
    var ctx = S.ctx;
    var mentionsOfMe = S.messages.filter(function (m) { return m.mentionsMe; }).slice(-5).reverse();
    S.side.replaceChildren.apply(S.side, [
      el("section", { class: "msg-side-card" }, [
        el("h3", { class: "drawer-h", text: "People · " + S.people.length }),
        el("ul", { class: "msg-people" }, S.people.map(function (p) {
          var b = el("button", { type: "button", class: "msg-person", title: "Mention " + p.name }, [K.avatarEl(p.avatar, p.name, "xs"), el("span", { text: p.name }), p.email === ctx.state.me.email ? el("span", { class: "muted small", text: "you" }) : el("span", { class: "msg-at", html: K.icon("at") })]);
          if (p.email !== ctx.state.me.email) b.addEventListener("click", function () { S.composer.mention(p); });
          return el("li", {}, [b]);
        })),
      ]),
      mentionsOfMe.length ? el("section", { class: "msg-side-card" }, [
        el("h3", { class: "drawer-h", text: "Mentions of you" }),
        el("ul", { class: "msg-mentions" }, mentionsOfMe.map(function (m) {
          var b = el("button", { type: "button" }, [el("b", { text: m.author.name }), el("span", { class: "muted small", text: toDisplay(m.body, []).slice(0, 90) })]);
          b.addEventListener("click", function () { var t = S.list.querySelector('[data-id="' + m.id + '"]'); if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); t.classList.add("flash"); setTimeout(function () { t.classList.remove("flash"); }, 1400); } });
          return el("li", {}, [b]);
        })),
      ]) : null,
      el("section", { class: "msg-side-card msg-tips" }, [
        el("h3", { class: "drawer-h", text: "Tips" }),
        el("p", {}, [el("kbd", { text: "@" }), " mention someone"]),
        el("p", {}, [el("kbd", { text: "#" }), " link a task"]),
        el("p", {}, [el("kbd", { text: ":" }), " emoji, e.g. :tada"]),
        el("p", {}, [el("kbd", { text: "↑" }), " edit your last message"]),
        el("p", {}, [el("kbd", { text: "⇧ ↵" }), " new line"]),
      ]),
    ].filter(Boolean)); // replaceChildren(null) would print "null"
  }

  // ---------- composer ----------
  function buildComposer(ctx) {
    var input = el("textarea", { class: "msg-input", rows: "1", placeholder: "Message the team…  @ to mention, # for a task, : for emoji", "aria-label": "Write a message", maxlength: "4000" });
    var picked = [];
    var replyBar = el("div", { class: "msg-replying", hidden: true });
    var suggest = el("div", { class: "msg-suggest", role: "listbox", hidden: true });
    var emojiBtn = el("button", { type: "button", class: "msg-tool", title: "Emoji", "aria-label": "Insert emoji", html: K.icon("smile") });
    var atBtn = el("button", { type: "button", class: "msg-tool", title: "Mention someone", "aria-label": "Mention someone", html: K.icon("at") });
    var hashBtn = el("button", { type: "button", class: "msg-tool", title: "Link a task", "aria-label": "Link a task", html: K.icon("hash") });
    var send = el("button", { type: "button", class: "btn btn-primary btn-sm msg-send", "aria-label": "Send", html: K.icon("arrow") });
    var wrap = el("div", { class: "msg-composer" }, [suggest, replyBar, el("div", { class: "msg-box" }, [input, el("div", { class: "msg-tools" }, [emojiBtn, atBtn, hashBtn, el("span", { class: "spacer" }), el("span", { class: "muted small msg-hint", text: "↵ to send" }), send])])]);
    var sug = { items: [], active: 0, start: 0, kind: null };

    function fit() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 200) + "px"; }
    function insertAt(text, from, to) {
      var v = input.value;
      from = from === undefined ? input.selectionStart : from;
      to = to === undefined ? input.selectionEnd : to;
      input.value = v.slice(0, from) + text + v.slice(to);
      var pos = from + text.length;
      input.focus();
      input.setSelectionRange(pos, pos);
      fit();
    }

    // Suggestions for @people, #tasks and :emoji
    function trigger() {
      var upto = input.value.slice(0, input.selectionStart);
      var m = /(^|[\s(])([@#:])([^\s@#:]{0,30})$/.exec(upto);
      if (!m) return hide();
      var kind = m[2], q = m[3].toLowerCase();
      sug.start = upto.length - m[3].length - 1;
      sug.kind = kind;
      if (kind === "@") {
        // Match any word of the name (first name, surname) or the start of the email
        var others = S.people.filter(function (p) { return p.email !== ctx.state.me.email; });
        sug.items = others.filter(function (p) { return !q || p.name.toLowerCase().split(/\s+/).some(function (w) { return w.indexOf(q) === 0; }) || p.name.toLowerCase().indexOf(q) > -1 || p.email.indexOf(q) === 0; })
          .slice(0, 8).map(function (p) { return { label: p.name, sub: p.email, avatar: p, value: p }; });
        if (!sug.items.length) return showEmpty(others.length ? "No one on this project matches “" + q + "”" : "No teammates on this project yet", !others.length);
      }
      else if (kind === "#") sug.items = (ctx.state.data ? ctx.state.data.tasks : S.tasks).filter(function (t) { return !q || t.title.toLowerCase().indexOf(q) > -1; }).slice(0, 7).map(function (t) { return { label: t.title, status: t.status, value: t }; });
      else {
        if (q.length < 2) return hide();
        sug.items = searchEmoji(q, 8).map(function (x) { return { label: ":" + x.k.split(" ")[0] + ":", emoji: x.e, value: x.e }; });
      }
      if (!sug.items.length) return hide();
      if (sug.kind !== sug.lastKind || q !== sug.lastQ) sug.active = 0;
      sug.lastKind = sug.kind; sug.lastQ = q;
      sug.active = Math.min(sug.active, sug.items.length - 1);
      drawSuggest();
    }
    function hide() { suggest.hidden = true; sug.items = []; sug.kind = null; }
    // The @ panel stays visible even when nobody matches, so it's clear what happened
    function showEmpty(text, invite) {
      sug.items = [];
      suggest.hidden = false;
      suggest.replaceChildren.apply(suggest, [
        el("p", { class: "msg-suggest-title", text: "Mention" }),
        el("p", { class: "msg-suggest-empty" }, [text, invite ? el("a", { href: "/team", text: " Invite teammates" }) : null]),
      ]);
    }
    function drawSuggest() {
      suggest.hidden = false;
      suggest.replaceChildren.apply(suggest, [el("p", { class: "msg-suggest-title", text: sug.kind === "@" ? "Mention" : sug.kind === "#" ? "Link a task" : "Emoji" })].concat(sug.items.map(function (it, i) {
        var b = el("button", { type: "button", role: "option", "aria-selected": String(i === sug.active), class: "msg-suggest-item" + (i === sug.active ? " on" : "") }, [
          it.avatar ? K.avatarEl(it.avatar.avatar, it.label, "xs") : it.emoji ? el("span", { class: "msg-suggest-emoji", text: it.emoji }) : ctx.statusDot(it.status),
          el("span", { text: it.label }), it.sub ? el("span", { class: "muted small", text: it.sub }) : null,
        ]);
        b.addEventListener("pointerdown", function (e) { e.preventDefault(); choose(i); });
        return b;
      })));
    }
    function choose(i) {
      var it = sug.items[i];
      if (!it) return;
      var end = input.selectionStart;
      if (sug.kind === "@") { var text = "@" + it.value.name; picked.push({ text: text, token: "@[" + it.value.name + "](" + it.value.email + ")" }); insertAt(text + " ", sug.start, end); }
      else if (sug.kind === "#") { var t = "#" + it.value.title; picked.push({ text: t, token: "#[" + it.value.title.replace(/[\]]/g, "") + "](" + it.value.id + ")" }); insertAt(t + " ", sug.start, end); }
      else { remember(it.value); insertAt(it.value, sug.start, end); }
      hide();
    }

    function reset() {
      input.value = ""; picked = []; S.replyTo = null; S.editing = null; replyBar.hidden = true; wrap.classList.remove("editing"); send.innerHTML = K.icon("arrow"); fit();
      try { sessionStorage.removeItem("kowari-draft-" + S.pid); } catch (e) {}
    }
    async function submit() {
      var raw = input.value.trim();
      if (!raw) return;
      var body = toTokens(raw, picked);
      var editing = S.editing, replyTo = S.replyTo;
      reset();
      try {
        if (editing) {
          editing.body = body; editing.editedAt = Date.now(); paint();
          await api("/api/messages/" + encodeURIComponent(editing.id), { method: "PATCH", body: { body: body } });
        } else {
          var tmp = { id: "tmp-" + Date.now(), body: body, author: { name: ctx.state.me.name, email: ctx.state.me.email, avatar: ctx.state.me.avatar }, mine: true, createdAt: Date.now(), reactions: [], replyTo: replyTo ? { id: replyTo.id, name: replyTo.author.name, excerpt: toDisplay(replyTo.body, []).slice(0, 140) } : null, pending: true };
          S.messages.push(tmp);
          S.firstUnreadAt = null;
          paint(true);
          var res = await api("/api/projects/" + encodeURIComponent(S.pid) + "/messages", { method: "POST", body: { body: body, replyTo: replyTo ? replyTo.id : undefined } });
          S.messages = S.messages.filter(function (m) { return m !== tmp && m.id !== res.message.id; }).concat([res.message]);
          paint(true);
        }
        poll();
      } catch (err) {
        K.toast(err.message);
        S.messages = S.messages.filter(function (m) { return !m.pending; });
        input.value = raw; fit(); paint();
      }
    }

    input.addEventListener("input", function () { fit(); trigger(); try { sessionStorage.setItem("kowari-draft-" + S.pid, input.value); } catch (e) {} });
    input.addEventListener("click", trigger);
    input.addEventListener("keydown", function (e) {
      if (!suggest.hidden && !sug.items.length && e.key === "Escape") { e.preventDefault(); hide(); return; }
      if (!suggest.hidden && sug.items.length) {
        if (e.key === "ArrowDown") { e.preventDefault(); sug.active = (sug.active + 1) % sug.items.length; drawSuggest(); return; }
        if (e.key === "ArrowUp") { e.preventDefault(); sug.active = (sug.active - 1 + sug.items.length) % sug.items.length; drawSuggest(); return; }
        if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(sug.active); return; }
        if (e.key === "Escape") { e.preventDefault(); hide(); return; }
      }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); return; }
      if (e.key === "Escape" && (S.replyTo || S.editing)) { e.preventDefault(); reset(); return; }
      if (e.key === "ArrowUp" && !input.value) {
        var mine = S.messages.filter(function (m) { return m.mine && !m.deleted && !m.pending; });
        if (mine.length) { e.preventDefault(); self.edit(mine[mine.length - 1]); }
      }
    });
    input.addEventListener("blur", function () { setTimeout(hide, 150); });
    send.addEventListener("click", submit);
    emojiBtn.addEventListener("click", function () { openPicker(emojiBtn, function (e) { insertAt(e); }); });
    atBtn.addEventListener("click", function () { insertAt((input.value && !/\s$/.test(input.value.slice(0, input.selectionStart)) ? " " : "") + "@"); trigger(); });
    hashBtn.addEventListener("click", function () { insertAt((input.value && !/\s$/.test(input.value.slice(0, input.selectionStart)) ? " " : "") + "#"); trigger(); });
    try { var draft = sessionStorage.getItem("kowari-draft-" + (S && S.pid)); if (draft) { input.value = draft; setTimeout(fit); } } catch (e) {}

    var self = {
      el: wrap, input: input,
      insert: function (text) { insertAt(text); },
      mention: function (p) { var text = "@" + p.name; picked.push({ text: text, token: "@[" + p.name + "](" + p.email + ")" }); insertAt((input.value && !/\s$/.test(input.value) ? " " : "") + text + " ", input.value.length, input.value.length); },
      reply: function (m) {
        S.editing = null; wrap.classList.remove("editing");
        S.replyTo = m;
        replyBar.hidden = false;
        var x = el("button", { type: "button", class: "icon-btn", "aria-label": "Cancel reply", html: K.icon("x"), onclick: reset });
        replyBar.replaceChildren(el("span", { html: K.icon("reply") }), el("span", {}, ["Replying to ", el("b", { text: m.author.name }), el("span", { class: "muted", text: " · " + toDisplay(m.body, []).slice(0, 80) })]), x);
        input.focus();
      },
      edit: function (m) {
        S.replyTo = null;
        S.editing = m;
        picked = [];
        input.value = toDisplay(m.body, picked);
        wrap.classList.add("editing");
        replyBar.hidden = false;
        replyBar.replaceChildren(el("span", { html: K.icon("edit") }), el("span", { text: "Editing your message · Esc to cancel" }), el("button", { type: "button", class: "icon-btn", "aria-label": "Cancel editing", html: K.icon("x"), onclick: reset }));
        send.innerHTML = K.icon("check");
        fit(); input.focus(); input.setSelectionRange(input.value.length, input.value.length);
      },
    };
    return self;
  }

  // ---------- live updates ----------
  var pollTimer = null;
  var polling = false;
  async function poll() {
    if (!S || !S.loaded || polling) return;
    polling = true;
    try {
      var d = await api("/api/projects/" + encodeURIComponent(S.pid) + "/messages?since=" + S.since);
      S.since = d.now - 2000;
      if (d.messages.length) {
        var byId = {};
        S.messages.forEach(function (m, i) { byId[m.id] = i; });
        var fresh = false;
        d.messages.forEach(function (m) {
          if (byId[m.id] !== undefined) S.messages[byId[m.id]] = m;
          else { S.messages.push(m); if (!m.mine) fresh = true; }
        });
        S.messages.sort(function (a, b) { return a.createdAt - b.createdAt; });
        var stick = nearBottom();
        paint();
        if (fresh && !stick) S.jump.hidden = false;
        if (fresh && document.visibilityState === "visible") markRead();
      }
    } catch (e) { /* try again next time */ }
    polling = false;
  }
  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(function () { if (document.visibilityState === "visible") poll(); }, 4000);
  }
  var readTimer = null;
  function markRead() {
    clearTimeout(readTimer);
    readTimer = setTimeout(function () {
      if (!S) return;
      api("/api/projects/" + encodeURIComponent(S.pid) + "/messages/read", { method: "POST" }).catch(function () {});
      S.ctx.setUnread(0, 0);
    }, 800);
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && S && S.list && document.body.contains(S.list)) { poll(); markRead(); } });

  // Away from the Messages tab: keep the unread badge fresh
  function watch(ctx) {
    clearInterval(watchTimer);
    var check = function () {
      if (document.visibilityState !== "visible" || ctx.state.tab === "messages") return;
      api("/api/projects/" + encodeURIComponent(ctx.projectId()) + "/messages?count=1").then(function (d) { ctx.setUnread(d.unread, d.mentions); }).catch(function () {});
    };
    check();
    watchTimer = setInterval(check, 30000);
  }
  function leave() { clearInterval(pollTimer); closePicker(); if (S) S.list = null; }

  window.KowariMessages = { view: view, watch: watch, leave: leave, renderBody: renderBody };
})();
