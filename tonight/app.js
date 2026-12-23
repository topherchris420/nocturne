// The screens of DC Tonight on the web. Rules live in engine.js; this file draws them, keeps the record in
// this browser's localStorage and hands out files. User text is only ever set as text.
(function () {
  "use strict";
  const E = window.Nocturne;
  const KEY = "nocturne-routine", DRAFT = "nocturne-routine-draft", BY = "nocturne-routine-by", BACKUP = "nocturne-routine-backup";
  const $ = (id) => document.getElementById(id);
  const now = () => Date.now();
  const cityName = (key) => E.SITES.find((s) => s.key === key).name;
  const time = (ms, city) => E.formatTime(ms, city);
  const night = (n) => E.formatNight(n);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const number = (x) => new Intl.NumberFormat(undefined, { maximumFractionDigits: x < 10 ? 1 : 0 }).format(x);
  const current = (light) => light.versions[light.versions.length - 1];

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else if (key === "value" || key === "checked") el[key] = value;
      else el.setAttribute(key, value === true ? "" : value);
    }
    el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }
  const button = (label, onclick, kind) => h("button", { type: "button", class: "button" + (kind ? " " + kind : ""), onclick }, label);
  const linkButton = (label, onclick, kind) => h("button", { type: "button", class: "link" + (kind ? " " + kind : ""), onclick }, label);

  // ---------------------------------------------------------------- the record in this browser
  let state = E.emptyState(), unreadable = null;
  let saved = true;                             // false once the record couldn't be stored: this tab then holds the only copy
  const memory = {};
  function read(key) {
    if (key in memory) return memory[key];
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
      delete memory[key];
    } catch (e) { memory[key] = value; }
    if (key === KEY) {
      saved = !(KEY in memory);
      warn(saved ? "" : "This browser isn’t saving your record. Download a backup before you close this page.");
    }
  }
  function warn(text) { $("warning").textContent = text || ""; $("warning").hidden = !text; }

  function load() {
    if (!saved) return;
    const text = read(KEY);
    unreadable = null;
    if (text === null) { state = E.emptyState(); return; }
    try {
      const found = JSON.parse(text);
      if (found.schema !== E.SCHEMA) throw new Error("unknown format");
      E.summary(found.lights, found.checks, now());
      state = found;
    } catch (e) { unreadable = text; state = E.emptyState(); }
  }
  // Every change starts from what is stored now, so a second open tab can't undo it.
  function update(change) {
    load();
    state = change(state);
    write(KEY, JSON.stringify(state));
  }
  const replaceLight = (light) => update((s) => Object.assign({}, s, {
    lights: s.lights.some((l) => l.id === light.id) ? s.lights.map((l) => (l.id === light.id ? light : l)) : s.lights.concat(light) }));
  const putCheck = (check) => update((s) => Object.assign({}, s, { checks: s.checks
    .filter((c) => c.light_id !== check.light_id || c.night !== check.night).concat(check) }));
  const dropCheck = (id, n) => update((s) => Object.assign({}, s, { checks: s.checks.filter((c) => c.light_id !== id || c.night !== n) }));

  function backupInfo() { try { return JSON.parse(read(BACKUP)) || { at: null, checks: 0 }; } catch (e) { return { at: null, checks: 0 }; } }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function backup() {
    download(`nocturne-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2) + "\n", "application/json");
    write(BACKUP, JSON.stringify({ at: now(), checks: state.checks.length }));
    say("Backup downloaded.");
    render();
  }
  function restore() {
    const input = h("input", { type: "file", accept: "application/json,.json" });
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        if (file.size > 20e6) throw new Error("This backup can’t be used: it is larger than 20 MB.");
        const found = E.parseBackup(await file.text(), now());
        const has = `${plural(found.lights.length, "light", "lights")} and ${plural(found.checks.length, "check", "checks")}`;
        if (state.lights.length && !confirm(`Replace what’s in this browser with this backup of ${has}?`)) return;
        state = found;
        unreadable = null;
        write(KEY, JSON.stringify(state));
        write(BACKUP, JSON.stringify({ at: now(), checks: state.checks.length }));
        say(`Restored ${has}.`);
        go("#/");
      } catch (e) { say(e.message); }
    });
    input.click();
  }

  let sayTimer = 0, said = 0;
  function say(text, label, action) {
    clearTimeout(sayTimer);
    said = now();
    $("status").replaceChildren(h("div", {}, h("span", {}, text), action
      ? h("button", { type: "button", class: "link", onclick: () => { $("status").replaceChildren(); action(); } }, label)
      : h("button", { type: "button", class: "link", onclick: () => $("status").replaceChildren() }, "Close")));
    sayTimer = setTimeout(() => $("status").replaceChildren(), 12000);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); say("Copied."); }
    catch (e) { say("This browser wouldn’t copy it. Select the text and copy it yourself."); }
  }
  async function share(text) {
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    copy(text);
  }

  // ---------------------------------------------------------------- the wall
  const STATES = { done: ["✓", "off"], skipped: ["–", "skipped"], problem: ["!", "problem"], missed: ["?", "not checked"], waiting: ["?", "waiting for a check"] };
  let justDone = null;                          // the night whose window should be seen going dark

  function wall(light, rows, weeks, caption) {
    const byNight = new Map(rows.map((r) => [r.night, r]));
    const next = light && E.upcoming(light, now());
    const last = next && E.isTonight(next, now()) ? next.night : rows.length ? rows[rows.length - 1].night : null;
    if (!last) return null;
    const at = (n) => Date.parse(n + "T00:00Z"), iso = (ms) => new Date(ms).toISOString().slice(0, 10);
    const saturday = at(last) + (6 - new Date(at(last)).getUTCDay()) * 864e5;
    const first = Math.max(saturday - weeks * 7 * 864e5 + 864e5, at(rows.length ? rows[0].night : last) - new Date(at(rows.length ? rows[0].night : last)).getUTCDay() * 864e5);
    const body = [];
    for (let week = first; week < saturday; week += 7 * 864e5) {
      body.push(h("tr", {}, [0, 1, 2, 3, 4, 5, 6].map((d) => {
        const n = iso(week + d * 864e5), row = byNight.get(n), day = Number(n.slice(8));
        if (!row) {
          return next && next.night === n && n === last
            ? h("td", {}, h("span", { class: "window coming" }, String(day), h("span", { class: "sr" }, next.underway ? " under way" : " tonight"))) : h("td");
        }
        const [mark, word] = STATES[row.state];
        const fresh = justDone === row.light_id + n;
        const cell = h("span", { class: "window " + (fresh ? "" : row.state), title: `${night(n)}: ${word}` },
          h("b", { "aria-hidden": "true" }, mark), String(day), h("span", { class: "sr" }, " " + word));
        if (fresh) { justDone = null; requestAnimationFrame(() => requestAnimationFrame(() => cell.classList.add(row.state))); }
        return h("td", {}, cell);
      })));
    }
    return h("figure", { class: "wall" }, h("table", {}, h("caption", { class: "sr" }, "Each planned night, by week"),
      h("thead", {}, h("tr", {}, ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => h("th", { scope: "col" }, d)))),
      h("tbody", {}, body)), caption && h("figcaption", { class: "soft small" }, caption));
  }
  const key = () => h("ul", { class: "key" }, [["done", "✓", "Off"], ["waiting", "?", "Waiting for a check"], ["", "–", "Skipped"], ["", "!", "Problem"], ["", "?", "Not checked"]]
    .map(([c, mark, word]) => h("li", {}, h("i", { class: c, "aria-hidden": "true" }, mark), word)));

  function totals(lights) {
    const s = E.summary(lights, state.checks, now());
    if (!s.nights) return h("p", { class: "totals soft" }, "The first window shows up here once its night is over.");
    const what = [`${s.done} of ${plural(s.nights, "night", "nights")} done`];
    if (s.hours) what.push(`${number(s.hours)} hours off after dark`);
    if (s.blindHours) what.push(`${number(s.blindHours)} hours with blinds closed`);
    if (s.kwh) what.push(`about ${number(s.kwh)} kWh saved`);
    return h("div", { class: "totals stack" }, h("p", {}, h("b", {}, what[0]), what.length > 1 ? ", " + what.slice(1).join(", ") + "." : "."),
      s.kwh || s.unquantified ? h("p", { class: "soft small" }, s.unquantified
        ? `${plural(s.unquantified, "night has", "nights have")} no wattage, so ${s.unquantified === 1 ? "its" : "their"} electricity isn’t counted.`
        : "Electricity is estimated from the wattage you entered.") : null);
  }

  // ---------------------------------------------------------------- checking a night
  const typedBy = () => { const el = $("by"); return el ? el.value : read(BY) || ""; };
  function record(light, n, given, card) {
    try {
      const check = E.makeCheck(light, n, Object.assign({ by: typedBy() }, given), now());
      const before = state.checks.find((c) => c.light_id === light.id && c.night === n);
      write(BY, check.by);
      if (check.status === "done") justDone = light.id + n;
      putCheck(check);
      render(true);
      const words = { done: "off", skipped: "skipped", problem: "problem recorded" };
      say(`${current(light).label}, ${night(n)}: ${words[check.status]}.`, "Undo",
        () => { if (before) putCheck(before); else dropCheck(light.id, n); render(true); });
    } catch (e) {
      card.querySelector(".error").textContent = e.message;
      if (!typedBy().trim() && $("by")) $("by").focus();
    }
  }
  function checkCard(light, row, heading) {
    const v = [...light.versions].reverse().find((x) => x.from <= row.night), id = `${light.id}-${row.night}`;
    const blinds = row.kind === "close_blinds";
    const shorter = h("div", { class: "extra stack", hidden: true },
      h("p", {}, `${blinds ? "Closed" : "Off"} for part of the window? Enter when it really was.`),
      h("div", { class: "pair" }, [["from", "From", v.start], ["to", "Until", v.end]].map(([k, label, value]) =>
        h("div", {}, h("label", { for: id + k }, label), h("input", { class: "input", type: "time", id: id + k, value })))),
      button("Done for these hours", () => record(light, row.night, { status: "done", from: $(id + "from").value, to: $(id + "to").value }, card)));
    const trouble = h("div", { class: "extra stack", hidden: true },
      h("p", { class: "note" }, `Put it back now if you need to: ${v.rollback}`),
      h("div", {}, h("label", { for: id + "note" }, "What happened?"), h("input", { class: "input", id: id + "note", maxlength: "500" })),
      button("Save problem", () => record(light, row.night, { status: "problem", note: $(id + "note").value }, card)));
    const toggle = (panel, other) => () => { other.hidden = true; panel.hidden = !panel.hidden; if (!panel.hidden) panel.querySelector("input").focus(); };
    const card = h("div", { class: "check" }, h(heading || "h3", {}, `${v.label}, ${night(row.night)}`),
      h("p", { class: "soft" }, `${time(row.start, v.city)} to ${time(row.end, v.city)}. Check: ${v.how}`),
      h("div", { class: "answers" }, button("Done", () => record(light, row.night, { status: "done" }, card), "main"),
        button("Skipped", () => record(light, row.night, { status: "skipped" }, card)), button("Problem", toggle(trouble, shorter))),
      linkButton(blinds ? "Closed for a shorter time" : "Off for a shorter time", toggle(shorter, trouble)), shorter, trouble,
      h("p", { class: "error", role: "alert" }));
    return card;
  }
  const byField = () => h("div", { class: "by" }, h("label", { for: "by" }, "Checked by"),
    h("input", { class: "input", id: "by", value: read(BY) || "", autocomplete: "name", maxlength: "200" }));
  const doneMeans = (kinds) => h("p", { class: "soft" }, `“Done” means ${kinds.every((k) => k === "close_blinds") ? "the blinds stayed closed" : "it was off"} for the whole time, people had the light they needed, and nothing else was left on in its place.`);

  // ---------------------------------------------------------------- home
  function example() {
    const today = Date.parse(E.tonight("dc", now()) + "T00:00Z"), sunday = today - new Date(today).getUTCDay() * 864e5, nights = [];
    for (let i = 28; i >= 1; i--) {                             // four whole weeks, up to last Saturday
      nights.push({ light_id: "example", night: new Date(sunday - i * 864e5).toISOString().slice(0, 10),
        state: i === 24 || i === 9 ? "skipped" : i === 15 ? "missed" : "done" });
    }
    return wall(null, nights, 4, "An example: four weeks of a shop sign. Each window is a night. The dark ones are nights it was off.");
  }
  function backupBlock() {
    const info = backupInfo(), unsaved = state.checks.length - info.checks;
    return h("section", { class: "block narrow stack" }, h("h2", {}, "Keep a copy"),
      h("p", { class: unsaved >= 5 ? "note" : "" }, `This record is only in this browser. Clearing the browser’s data erases it, and some browsers clear pages you haven’t visited for a while. ${info.at ? `Last backup: ${new Date(info.at).toLocaleDateString()}.` : "You haven’t downloaded a backup yet."}`),
      h("div", { class: "row" }, button("Download a backup", backup), button("Restore a backup", restore)));
  }
  const requestLink = () => h("p", {}, h("a", { href: "#/request" }, "Is it a streetlight, or someone else’s light? Write them a request."));

  function home() {
    if (unreadable !== null) {
      return h("div", { class: "narrow stack" }, h("h1", { tabindex: "-1" }, "This browser’s record can’t be read"),
        h("p", {}, "Nothing has been deleted. Download what’s there, then restore a backup or start over."),
        h("div", { class: "row" }, button("Download what’s there", () => download("nocturne-unreadable.txt", unreadable, "text/plain"), "main"), button("Restore a backup", restore),
          button("Start over", () => { if (confirm("Erase the record in this browser?")) { write(KEY, null); load(); render(); } }, "bad")));
    }
    const draft = readDraft();
    const resume = draft && draft.fields.label ? h("p", {}, h("a", { href: `#/new/${draft.step || 1}` }, `Finish setting up ${draft.fields.label}`)) : null;
    if (!state.lights.length) {
      return h("div", { class: "home" }, h("div", {}, h("h1", { tabindex: "-1" }, "Switch off a light nobody needs tonight"),
        h("p", { class: "lede" }, "A sign, a facade, an empty floor. Say when nobody needs it and who switches it off. Each morning, one tap records whether it happened."),
        h("div", { class: "row nav" }, h("a", { class: "button main", href: "#/new/1" }, "Set up a light"), button("Restore a backup", restore)),
        h("div", { class: "block stack" }, resume, requestLink(),
          h("p", {}, h("a", { href: "https://github.com/topherchris420/nocturne/blob/main/docs/FOR_BUILDING_OWNERS.md" }, "Own a building? You could help measure what this does to the sky.")))),
        h("div", { class: "beside block" }, example()));
    }
    const rows = state.lights.map((light) => [light, E.nights(light, state.checks, now())]);
    const waiting = rows.flatMap(([light, all]) => all.filter((r) => r.state === "waiting").map((r) => [light, r])).sort((a, b) => a[1].end - b[1].end);
    const next = state.lights.map((light) => E.upcoming(light, now())).filter(Boolean).sort((a, b) => a.start - b.start);
    const soon = next.filter((n) => E.isTonight(n, now()));
    const blinds = (list) => list.every((k) => k === "close_blinds");
    const title = waiting.length ? (blinds(waiting.map(([, r]) => r.kind)) ? "Did the blinds stay closed?" : "Did it stay off?")
      : soon.length ? (soon.some((n) => !n.underway) ? "Nothing to check until morning" : "Under way until morning") : next.length ? "Nothing planned tonight" : "No light is running yet";
    return h("div", { class: "home" },
      h("div", {}, h("h1", { tabindex: "-1" }, title),
        waiting.length ? [byField(), doneMeans(waiting.map(([, r]) => r.kind)), h("div", { class: "extra" }, waiting.map(([light, r]) => checkCard(light, r, "h2")))] : null),
      soon.length ? h("section", { class: "block" }, h("h2", {}, "Tonight"), h("ul", { class: "plain tonight" }, soon.map((n) => h("li", {},
        h("span", { class: "at" }, time(n.start, n.version.city)), h("div", {}, h("h3", {}, `${n.version.kind === "close_blinds" ? "Close" : "Switch off"} ${n.version.label}`),
          h("p", { class: "soft" }, `${n.version.circuit}. ${n.version.owner}, until ${time(n.end, n.version.city)}.`)))))) : null,
      h("section", { class: "beside block" }, h("h2", {}, "The record"), rows.map(([light, all]) => {
        const drawing = wall(light, all, state.lights.length > 1 ? 2 : 5);
        return state.lights.length > 1 ? h("div", { class: "stack extra" }, h("h3", {}, current(light).label), drawing) : drawing;
      }), rows.some(([, all]) => all.length) ? key() : null, totals(state.lights),
        rows.some(([, all]) => all.length) ? h("div", { class: "row extra" }, button("Share the record", () => share(E.shareText(state.lights, state.checks, now())))) : null),
      h("section", { class: "block" }, h("h2", {}, "Lights"), h("ul", { class: "plain lights" }, state.lights.map((light) => {
        const v = current(light), missing = E.reasons(v), n = E.upcoming(light, now());
        return h("li", {}, h("a", { href: `#/light/${light.id}` }, h("h3", {}, v.label || "Unnamed light"),
          h("p", { class: "soft" }, !v.active ? "Stopped" : missing.length ? `Not started: ${plural(missing.length, "thing", "things")} to finish` : n ? `Next: ${nextText(n)}` : "Nothing planned")));
      })), h("div", { class: "row extra" }, h("a", { class: "button", href: "#/new/1" }, "Set up another light"), h("a", { class: "button", href: "#/sheet" }, "Print the closing sheet")),
        h("div", { class: "extra stack" }, resume, requestLink())),
      backupBlock());
  }
  const nextText = (n) => `${E.isTonight(n, now()) ? "tonight" : night(n.night)}, ${time(n.start, n.version.city)} to ${time(n.end, n.version.city)}`;

  // ---------------------------------------------------------------- setting up
  const draftKey = (id) => (id ? `${DRAFT}-${id}` : DRAFT);
  function readDraft(id) { try { const d = JSON.parse(read(draftKey(id))); return d && d.fields ? d : null; } catch (e) { return null; } }
  function guessCity() {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return (E.SITES.find((s) => s.zone === zone) || E.SITES[0]).key;
  }
  const blank = () => ({ city: state.lights.length ? current(state.lights[state.lights.length - 1]).city : guessCity(), kind: "switch_off", label: "", location: "",
    circuit: "", owner: "", start: "22:00", end: "06:00", days: [0, 1, 2, 3, 4, 5, 6], preserve: "", rollback: "", evidence: "", how: "", power_basis: "",
    watts: null, authorized: false, existing_control: false, service_reviewed: false, baseline_on: false });

  function setup(id, step) {
    const light = id && state.lights.find((l) => l.id === id);
    if (id && !light) return missingPage();
    let draft = readDraft(id);
    if (!draft) {
      const fields = light ? Object.assign({}, current(light)) : blank();
      delete fields.from;
      delete fields.active;
      draft = { fields };
    }
    const f = draft.fields, base = id ? `#/light/${id}/edit/` : "#/new/", blinds = f.kind === "close_blinds";
    const set = (name, value) => {
      Object.assign(f, E.change(f, name, value));
      write(draftKey(id), JSON.stringify(Object.assign(draft, { step })));
      for (const flag of ["authorized", "service_reviewed", "baseline_on"]) if ($("f-" + flag)) $("f-" + flag).checked = f[flag];
    };
    const text = (name, label, hint, props) => h("div", { class: "question" }, h("label", { for: "f-" + name }, label), hint && h("p", { class: "hint", id: "h-" + name }, hint),
      h("input", Object.assign({ class: "input", id: "f-" + name, "aria-describedby": hint && "h-" + name, value: f[name], maxlength: "500", oninput: (e) => set(name, e.target.value) }, props)));
    const agree = (name, label) => h("label", { class: "agree" }, h("input", { type: "checkbox", id: "f-" + name, checked: f[name], onchange: (e) => set(name, e.target.checked) }), h("span", {}, label));
    const steps = [];

    steps.push(() => ["Which light?", h("div", { class: "question" }, h("label", { for: "f-city" }, "City"),
      h("p", { class: "hint", id: "h-city" }, "Sets the clock and the sunset. If yours isn’t here, pick the nearest one in your time zone."),
      h("select", { class: "input", id: "f-city", "aria-describedby": "h-city", onchange: (e) => set("city", e.target.value) }, E.SITES.map((s) => h("option", { value: s.key, selected: s.key === f.city }, s.name)))),
      h("fieldset", { class: "question" }, h("legend", {}, "What can you use?"), [["switch_off", "A switch or timer that turns it off"], ["close_blinds", "Blinds that keep the light inside"]].map(([v, label]) =>
        h("label", { class: "pick" }, h("input", { type: "radio", name: "kind", id: "f-kind-" + v, checked: f.kind === v, onchange: () => { set("kind", v); render(true); } }), h("span", {}, label)))),
      text("label", "What do you call it?", "For example, Front sign"),
      text("location", "Where is it?", "So someone new could find it"),
      text("circuit", blinds ? "Which blinds?" : "Which switch or timer?", blinds ? "For example, third floor, street side" : "For example, panel B, switch 4. Choose one that controls nothing people need."),
      agree("existing_control", blinds ? "The blinds are already there and working." : "The switch or timer is already there and working."), h("div", { class: "question" }, requestLink())]);

    steps.push(() => {
      const sun = h("p", { class: "note question" });
      const showSun = () => {
        const n = E.tonight(f.city, now()), s = E.sunTimes(f.city, n);
        const [a, b] = [f.start, f.end].map((c) => (Number(c.slice(0, 2)) * 60 + Number(c.slice(3)) + 720) % 1440);
        const hours = b > a ? E.windowOf(f, n).nightHours : 0;
        sun.textContent = (s.sunset && s.sunrise ? `Tonight in ${cityName(f.city)} the sun sets at ${time(s.sunset, f.city)} and rises at ${time(s.sunrise, f.city)}. ` : `The sun doesn’t both set and rise in ${cityName(f.city)} tonight. `)
          + (b > a ? `${number(hours)} of your hours fall between sunset and sunrise. Only those count, so a summer night can count for less.` : "The end time needs to be later the same night. A night runs from noon to noon.");
      };
      const clock = (name, label) => h("div", {}, h("label", { for: "f-" + name }, label), h("input", { class: "input", type: "time", id: "f-" + name, value: f[name], required: true,
        onchange: (e) => { if (e.target.value) set(name, e.target.value); else e.target.value = f[name]; showSun(); } }));
      showSun();
      return ["When does nobody need it?", h("fieldset", { class: "question" }, h("legend", {}, blinds ? "Hours they can be closed" : "Hours it can be off"), h("div", { class: "pair" }, clock("start", "From"), clock("end", "Until"))), sun,
        h("fieldset", { class: "question" }, h("legend", {}, "Nights"), h("p", { class: "hint" }, "Friday means Friday evening into Saturday morning."),
          h("div", { class: "days" }, ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name, d) => h("label", {}, h("input", { type: "checkbox", id: "f-day-" + d, checked: f.days.includes(d),
            onchange: (e) => set("days", f.days.filter((x) => x !== d).concat(e.target.checked ? d : []).sort()) }), h("span", {}, name))))),
        text("evidence", blinds ? "How do you know light gets out during these hours?" : "How do you know it’s on during these hours now?", "For example, walked past at midnight on Tuesday"),
        blinds ? null : agree("baseline_on", "If nobody did anything, it would stay on for all of these hours.")];
    });

    steps.push(() => [blinds ? "Who closes them?" : "Who switches it off?", text("owner", blinds ? "Who closes the blinds?" : "Who switches it off?", "A person or a role, such as closing manager"),
      agree("authorized", "The owner or manager has agreed to this, for these hours and nights."),
      text("preserve", "What must stay lit?", "Exits, stairs, paths, security lighting, and rooms people are using"),
      agree("service_reviewed", "I’ve thought through the whole window, including cleaners and deliveries, and people keep the light they need."),
      text("rollback", "How do you put it back if there’s a problem?", "For example, turn switch 4 back on"),
      text("how", "How will you check it each morning?", "Something that shows it stayed off, such as the timer’s log or a look at closing and opening")]);

    if (!blinds) {
      steps.push(() => ["How much power does it use?", h("p", { class: "lede" }, "Optional. It turns hours into an estimate of electricity saved. Leave it blank if you don’t know."),
        h("div", { class: "question" }, h("label", { for: "f-watts" }, "Watts, for everything on this switch"), h("p", { class: "hint", id: "h-watts" }, "What it draws, including any transformer"),
          h("input", { class: "input", id: "f-watts", type: "number", inputmode: "decimal", min: "0", max: "10000000", step: "any", "aria-describedby": "h-watts", value: f.watts === null ? "" : f.watts,
            oninput: (e) => { const x = e.target.valueAsNumber; set("watts", Number.isFinite(x) && x >= 0 && x <= 1e7 ? x : null); } })),
        text("power_basis", "Where does that number come from?", "For example, meter reading on December 3. Without this, electricity isn’t counted.")]);
    }

    const at = Math.max(1, Math.min(step, steps.length)), final = at === steps.length;
    const [title, ...questions] = steps[at - 1]();
    const where = [["label", 1], ["Say where", 1], ["Say which", 1], ["already", 1], ["end time", 2], ["at least one night", 2], ["how you know", 2], ["otherwise stay", 2]];
    const stepOf = (reason) => (reason === "Name the light." ? 1 : (where.find(([words]) => reason.includes(words)) || [0, 3])[1]);
    const missing = h("div", {});
    const showMissing = () => {
      const left = final ? E.reasons(Object.assign({}, f, trimmed(f))) : [];
      missing.replaceChildren(...(left.length ? [h("div", { class: "note question" }, h("p", {}, id ? "You can save now, but it won’t run until these are confirmed for the hours, nights and switch as they are now:" : "You can save now, but it won’t start until these are done:"),
        h("ul", { class: "missing" }, left.map((r) => h("li", {}, stepOf(r) === at ? r : linkButton(r, () => go(base + stepOf(r)))))))] : []));
      if (save) save.textContent = left.length ? "Save for later" : light && !current(light).active ? "Save" : id ? `Save, from ${night(starts())}` : `Start on ${night(starts())}`;
    };
    const starts = () => { try { return E.saveLight(light || null, trimmed(f), now(), id || "new").versions.slice(-1)[0].from; } catch (e) { return E.tonight(f.city, now()); } };
    const error = h("p", { class: "error", role: "alert" });
    const save = final ? button("Save", () => {
      try {
        const saved = E.saveLight(light || null, trimmed(f), now(), id || (crypto.randomUUID ? crypto.randomUUID() : "light-" + now() + "-" + Math.floor(Math.random() * 1e6)), state.lights);
        replaceLight(saved);
        write(draftKey(id), null);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        say(`${current(saved).label || "Light"} saved.`);
        go(`#/light/${saved.id}`);
      } catch (e) { error.textContent = e.message; }
    }, "main") : null;
    showMissing();
    const form = h("form", { class: "narrow", novalidate: true, oninput: () => final && showMissing(), onchange: () => final && showMissing(),
      onsubmit: (e) => { e.preventDefault(); if (final) save.click(); else go(base + (at + 1)); } },
      h("p", { class: "steps" }, `Step ${at} of ${steps.length}`), h("h1", { tabindex: "-1" }, title), questions, missing, error,
      h("div", { class: "row nav" }, final ? save : h("button", { type: "submit", class: "button main" }, "Next"),
        at > 1 ? h("a", { class: "button", href: base + (at - 1) }, "Back") : null,
        linkButton(id ? "Discard changes" : "Discard", () => { write(draftKey(id), null); go(id ? `#/light/${id}` : "#/"); })));
    return form;
  }
  const trimmed = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));

  // ---------------------------------------------------------------- one light
  const missingPage = () => h("div", { class: "narrow stack" }, h("h1", { tabindex: "-1" }, "That light isn’t in this browser"), h("p", {}, h("a", { href: "#/" }, "See your lights")));
  function lightPage(id) {
    const light = state.lights.find((l) => l.id === id);
    if (!light) return missingPage();
    const v = current(light), missing = E.reasons(v), next = E.upcoming(light, now()), all = E.nights(light, state.checks, now());
    const running = v.active && !missing.length, blinds = v.kind === "close_blinds";
    const open = all.filter((r) => now() - r.end <= E.CHECK_DAYS * 864e5).reverse();
    const nightItem = (r) => {
      const c = r.check, panel = h("div", { hidden: true });
      const words = { done: `${blinds ? "Closed" : "Off"} ${number(r.hours)} hours after dark`, skipped: "Skipped", problem: "Problem", waiting: "Waiting for a check", missed: "Not checked" };
      return h("li", {}, h("h3", {}, night(r.night)), h("p", { class: "soft" }, `${words[r.state]}${c ? `. Checked by ${c.by}` : ""}${c && c.note ? `: ${c.note}` : ""}`),
        open.includes(r) ? [linkButton(c ? "Change" : "Check", (e) => { panel.hidden = !panel.hidden; if (!panel.hidden && !panel.firstChild) panel.append(checkCard(light, r)); e.target.setAttribute("aria-expanded", String(!panel.hidden)); }), panel] : null);
    };
    const links = running ? E.googleLinks(light, now()) : [];
    return h("div", { class: "home" }, h("div", {}, h("h1", { tabindex: "-1" }, v.label || "Unnamed light"),
      h("p", { class: "lede" }, !v.active ? "Stopped. Its record stays here." : missing.length ? "Not started yet." : next ? `Next: ${nextText(next)}. ${v.owner} ${blinds ? "closes them" : "switches it off"}.` : "Nothing planned."),
      missing.length && v.active ? h("div", { class: "note question" }, h("p", {}, "Still to do before it starts:"), h("ul", { class: "missing" }, missing.map((r) => h("li", {}, r))), h("a", { class: "button extra", href: `#/light/${id}/edit/1` }, "Finish setting up")) : null),
      running ? h("section", { class: "block stack narrow" }, h("h2", {}, "Reminders"), h("p", {}, `Two that repeat with this light: ${blinds ? "close them" : "switch it off"}, and check it in the morning. Replace them if you change its hours or nights.`),
        h("div", { class: "row" }, button("Add to calendar", () => download(`${(v.label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "light")}.ics`, E.calendar(light, now()), "text/calendar"), "main"),
          h("a", { class: "button", href: "#/sheet" }, "Print the closing sheet")),
        h("p", { class: "small soft" }, "On Android, use Google Calendar instead: ", h("a", { href: links[0].url, target: "_blank", rel: "noreferrer noopener" }, "evening reminder"), " and ",
          h("a", { href: links[1].url, target: "_blank", rel: "noreferrer noopener" }, "morning reminder"), ". These send the light’s name and times to Google.")) : null,
      h("section", { class: "beside block" }, h("h2", {}, "The record"), wall(light, all, 5), all.length ? key() : null, totals([light]),
        all.length ? h("div", { class: "row extra" }, button("Share the record", () => share(E.shareText([light], state.checks, now())))) : null),
      open.length ? h("section", { class: "block" }, h("h2", {}, "The last week"), byField(), doneMeans([v.kind]), h("ul", { class: "plain extra" }, open.map(nightItem))) : null,
      h("section", { class: "block" }, h("h2", {}, "Settings"), facts(v),
        h("div", { class: "row extra" }, h("a", { class: "button", href: `#/light/${id}/edit/1` }, "Edit"),
          button(v.active ? "Stop" : "Start again", () => {
            try { replaceLight(E.setActive(light, !v.active, now(), state.lights)); } catch (e) { say(e.message); return; }
            say(v.active ? `${v.label} stopped. Delete its calendar reminders too.` : `${v.label} started again.`);
            render();
          }),
          button("Delete", () => { if (confirm(`Delete ${v.label || "this light"} and its record of ${plural(all.length, "night", "nights")}? Download a backup first if you want to keep it.`)) {
            update((s) => Object.assign({}, s, { lights: s.lights.filter((l) => l.id !== id), checks: s.checks.filter((c) => c.light_id !== id) }));
            write(draftKey(id), null);
            say("Deleted.");
            go("#/");
          } }, "bad"))));
  }
  function facts(v, forStaff) {
    const days = v.days.length === 7 ? "Every night" : v.days.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") || "No nights chosen";
    const n = E.tonight(v.city, now()), w = E.windowOf(v, n), items = [["Where", `${v.location}, ${cityName(v.city)}`], [v.kind === "close_blinds" ? "Blinds" : "Switch or timer", v.circuit], ["When", `${days}, ${time(w.start, v.city)} to ${time(w.end, v.city)}`],
      ["Who", v.owner], ["Must stay lit", v.preserve], ["To put it back", v.rollback], ["Morning check", v.how]];
    if (v.kind === "switch_off" && !forStaff) items.push(["Power", v.watts === null ? "Not known" : `${number(v.watts)} watts${v.power_basis ? `, from: ${v.power_basis}` : ", source not given, so not counted"}`]);
    return h("dl", { class: "facts two" }, items.map(([k, x]) => h("div", {}, h("dt", {}, k), h("dd", {}, x || "Not filled in"))));
  }

  // ---------------------------------------------------------------- the sheet and the request
  function sheet() {
    const jobs = state.lights.filter((l) => E.upcoming(l, now()));
    return h("div", {}, h("h1", { tabindex: "-1" }, "Closing sheet"),
      jobs.length ? [h("p", { class: "lede" }, "If someone still needs a light, leave it on and write “skipped”."), h("div", { class: "row nav noprint" }, button("Print", () => window.print(), "main"), h("a", { class: "button", href: "#/" }, "Back")),
        jobs.map((light) => {
          const v = current(light), blinds = v.kind === "close_blinds";
          return h("section", { class: "job" }, h("h2", {}, `${blinds ? "Close" : "Switch off"} ${v.label}`), facts(v, true),
            h("div", { class: "scroll extra" }, h("table", {}, h("thead", {}, h("tr", {}, ["Night", blinds ? "Closed at" : "Off at", "Initials", blinds ? "Still closed in the morning?" : "Still off in the morning?", "Notes"].map((t) => h("th", { scope: "col" }, t)))),
              h("tbody", {}, E.planned(light, now(), 14).map((n) => h("tr", {}, h("th", { scope: "row" }, night(n.night)), h("td"), h("td"), h("td"), h("td"))))))); })]
        : [h("p", { class: "lede" }, "It lists each light that has started. None has yet."), h("p", { class: "nav" }, h("a", { class: "button main", href: "#/" }, "See your lights"))]);
  }

  let asked = null;
  function request() {
    asked = asked || { city: state.lights.length ? current(state.lights[0]).city : guessCity(), authority: "city", label: "", location: "", evidence: "" };
    const out = h("div", { class: "stack", hidden: true }), error = h("p", { class: "error", role: "alert" });
    const field = (name, label, hint) => h("div", { class: "question" }, h("label", { for: "r-" + name }, label), h("p", { class: "hint" }, hint),
      h("input", { class: "input", id: "r-" + name, value: asked[name], maxlength: "500", oninput: (e) => { asked[name] = e.target.value; out.hidden = true; } }));
    return h("form", { class: "narrow", novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      error.textContent = "";
      try {
        const text = E.requestDraft(asked);
        out.replaceChildren(h("h2", {}, "Your request"), h("pre", { class: "draft" }, text), h("div", { class: "row" }, button("Copy", () => copy(text), "main"), navigator.share ? button("Share", () => share(text)) : null),
          h("p", { class: "soft" }, "You send this yourself. Nocturne doesn’t send it or count it as a light switched off."));
        out.hidden = false;
        out.scrollIntoView({ block: "nearest" });
      } catch (e2) { error.textContent = e2.message; }
    } }, h("h1", { tabindex: "-1" }, "Ask for a light to be fixed"), h("p", { class: "lede" }, "Streetlights and other people’s lights are theirs to change. This writes a message for you to send."),
      h("div", { class: "question" }, h("label", { for: "r-city" }, "City"), h("select", { class: "input", id: "r-city", onchange: (e) => { asked.city = e.target.value; out.hidden = true; } }, E.SITES.map((s) => h("option", { value: s.key, selected: s.key === asked.city }, s.name)))),
      h("fieldset", { class: "question" }, h("legend", {}, "Who controls it?"), [["city", "The city: a street or alley light"], ["public", "A government building or monument"], ["private", "Another building or business"]].map(([v, label]) =>
        h("label", { class: "pick" }, h("input", { type: "radio", name: "authority", checked: asked.authority === v, onchange: () => { asked.authority = v; out.hidden = true; } }), h("span", {}, label)))),
      field("label", "Which light?", "For example, streetlight by the alley"), field("location", "Where is it?", "Address or block, and the pole number if there is one"),
      field("evidence", "What did you see, and when?", "For example, shines into a bedroom at 11 PM on December 3"), error,
      h("div", { class: "row nav" }, h("button", { type: "submit", class: "button main" }, "Write the request"), h("a", { class: "button", href: "#/" }, "Back")), h("div", { class: "block" }, out));
  }

  // ---------------------------------------------------------------- getting around
  function route() {
    const [, page, a, b, c] = location.hash.split("/");
    if (page === "new") return setup(null, Number(a) || 1);
    if (page === "light" && b === "edit") return setup(a, Number(c) || 1);
    if (page === "light") return lightPage(a);
    if (page === "sheet") return sheet();
    if (page === "request") return request();
    return home();
  }
  function sky() {
    const site = E.SITES.find((s) => s.key === (state.lights.length ? current(state.lights[0]).city : guessCity()));
    const dark = matchMedia("(prefers-color-scheme: dark)").matches || E.solarElevation(site.lat, site.lon, now()) < -0.833;
    document.documentElement.dataset.sky = dark ? "night" : "day";
    document.querySelector("meta[name=theme-color]").content = dark ? "#0d111c" : "#f7f5f1";
  }
  function render(stay) {
    sky();
    const view = route(), heading = view.querySelector("h1"), y = scrollY, focused = document.activeElement && document.activeElement.id;
    $("app").replaceChildren(view);
    $("home").hidden = !state.lights.length;
    document.title = `${heading.textContent} | Nocturne`;
    if (stay === true) { scrollTo(0, y); if (focused && $(focused)) $(focused).focus({ preventScroll: true }); } else { scrollTo(0, 0); if (stay !== "first") heading.focus({ preventScroll: true }); }
  }
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

  addEventListener("hashchange", () => { if (now() - said > 1000) $("status").replaceChildren(); render(); });
  addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) { load(); if (!busy()) render(true); } });
  // Coming back in the morning to a tab left open overnight: show the new night, but not over someone's typing.
  const busy = () => document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !busy()) { load(); render(true); } });

  load();
  render("first");
})();
