// The rules behind DC Tonight on the web: what makes a light ready, which nights are expected, what a
// checked night earns, and the files a building can take away. No page, storage or network here.
//
// Follows vdl7/tonight.py, vdl7/clock.py and vdl7/sites.py; tests/test_web_tonight.py holds them together.
// A night is named by its evening ("2026-12-23") and runs noon to noon in the building's city. Instants
// are milliseconds since 1970. A light keeps every version of its settings, each from a night onwards, so
// an edit never changes what an earlier night earned.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Nocturne = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SCHEMA = "nocturne-routine/1";
  const HOUR = 3600e3, DAY = 24 * HOUR, CHECK_DAYS = 7;
  const SUNRISE_ELEVATION = -0.833;           // refraction and the Sun's radius included, as in vdl7/clock.py
  const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
  const mod = (a, n) => ((a % n) + n) % n;

  // key, name, latitude, longitude, IANA zone, POSIX rule: the cities of vdl7/sites.py
  const SITES = [
    ["dc", "Washington, DC", 38.8977, -77.0365, "America/New_York", "EST5EDT,M3.2.0,M11.1.0"],
    ["nyc", "New York, NY", 40.7128, -74.0060, "America/New_York", "EST5EDT,M3.2.0,M11.1.0"],
    ["chicago", "Chicago, IL", 41.8781, -87.6298, "America/Chicago", "CST6CDT,M3.2.0,M11.1.0"],
    ["tucson", "Tucson, AZ", 32.2226, -110.9747, "America/Phoenix", "MST7"],
    ["flagstaff", "Flagstaff, AZ", 35.1983, -111.6513, "America/Phoenix", "MST7"],
    ["la", "Los Angeles, CA", 34.0522, -118.2437, "America/Los_Angeles", "PST8PDT,M3.2.0,M11.1.0"],
    ["anchorage", "Anchorage, AK", 61.2181, -149.9003, "America/Anchorage", "AKST9AKDT,M3.2.0,M11.1.0"],
    ["honolulu", "Honolulu, HI", 21.3069, -157.8583, "Pacific/Honolulu", "HST10"],
    ["london", "London, UK", 51.5074, -0.1278, "Europe/London", "GMT0BST,M3.5.0/1,M10.5.0"],
    ["paris", "Paris, France", 48.8566, 2.3522, "Europe/Paris", "CET-1CEST,M3.5.0,M10.5.0/3"],
    ["reykjavik", "Reykjavik, Iceland", 64.1466, -21.9426, "Atlantic/Reykjavik", "GMT0"],
    ["tromso", "Tromso, Norway", 69.6492, 18.9553, "Europe/Oslo", "CET-1CEST,M3.5.0,M10.5.0/3"],
    ["sydney", "Sydney, Australia", -33.8688, 151.2093, "Australia/Sydney", "AEST-10AEDT,M10.1.0,M4.1.0/3"],
    ["adelaide", "Adelaide, Australia", -34.9285, 138.6007, "Australia/Adelaide", "ACST-9:30ACDT,M10.1.0,M4.1.0/3"],
    ["auckland", "Auckland, New Zealand", -36.8485, 174.7633, "Pacific/Auckland", "NZST-12NZDT,M9.5.0,M4.1.0/3"],
    ["santiago", "Santiago, Chile", -33.4489, -70.6693, "America/Santiago", "<-04>4<-03>,M9.1.6/24,M4.1.6/24"],
    ["tehran", "Tehran, Iran", 35.6892, 51.3890, "Asia/Tehran", "<+0330>-3:30"],
  ].map(([key, name, lat, lon, zone, rule]) => ({ key, name, lat, lon, zone, rule }));
  const cities = new Map(SITES.map((s) => [s.key, s]));

  // ---------------------------------------------------------------- the Sun (NOAA, as vdl7/clock.py)
  function solarElevation(lat, lon, ms) {
    const jc = (ms / DAY + 2440587.5 - 2451545) / 36525;
    const l0 = mod(280.46646 + jc * (36000.76983 + jc * 0.0003032), 360);
    const m = rad(357.52911 + jc * (35999.05029 - 0.0001537 * jc));
    const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
    const c = Math.sin(m) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
      + Math.sin(2 * m) * (0.019993 - 0.000101 * jc) + Math.sin(3 * m) * 0.000289;
    const omega = rad(125.04 - 1934.136 * jc);
    const longitude = rad(l0 + c - 0.00569 - 0.00478 * Math.sin(omega));
    const eps = rad(23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60
      + 0.00256 * Math.cos(omega));
    const decl = Math.asin(Math.sin(eps) * Math.sin(longitude));
    const y = Math.tan(eps / 2) ** 2, l = rad(l0);
    const eqtime = 4 * deg(y * Math.sin(2 * l) - 2 * e * Math.sin(m) + 4 * e * y * Math.sin(m) * Math.cos(2 * l)
      - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * m));
    const ha = rad(mod(mod(ms, DAY) / 60e3 + eqtime + 4 * lon, 1440) / 4 - 180);
    const cosZenith = Math.sin(rad(lat)) * Math.sin(decl) + Math.cos(rad(lat)) * Math.cos(decl) * Math.cos(ha);
    return 90 - deg(Math.acos(Math.max(-1, Math.min(1, cosZenith))));
  }

  // [{at, down}] where the Sun sets (down) or rises within [start, end], to the second.
  function sunCrossings(site, start, end) {
    const below = (t) => solarElevation(site.lat, site.lon, t) < SUNRISE_ELEVATION;
    const out = [];
    let t = start, was = below(start);
    while (t < end) {
      const next = Math.min(t + 10 * 60e3, end);
      if (below(next) !== was) {
        let lo = t, hi = next;
        while (hi - lo > 1000) {
          const mid = (lo + hi) / 2;
          if (below(mid) === was) lo = mid; else hi = mid;
        }
        was = !was;
        out.push({ at: hi, down: was });
      }
      t = next;
    }
    return out;
  }

  // Hours of [start, end] with the Sun below the horizon.
  function nightHours(site, start, end) {
    if (end <= start) return 0;
    let since = solarElevation(site.lat, site.lon, start) < SUNRISE_ELEVATION ? start : null, total = 0;
    for (const { at, down } of sunCrossings(site, start, end)) {
      if (down) since = at;
      else { total += at - since; since = null; }
    }
    return (total + (since === null ? 0 : end - since)) / HOUR;
  }

  // ---------------------------------------------------------------- local time
  const formatters = new Map();
  function wallClock(zone, ms) {                // the local date and time at `ms`, as if it were UTC
    if (!formatters.has(zone)) {
      formatters.set(zone, new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric",
        month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }));
    }
    const p = {};
    for (const { type, value } of formatters.get(zone).formatToParts(ms)) p[type] = Number(value);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  const offset = (zone, ms) => wallClock(zone, ms) - Math.floor(ms / 1000) * 1000;

  // A local clock time as an instant. When the clock change repeats it, `prefer` picks the "earlier" or
  // "later" one; when the change skips it, both give the moment of the change.
  function localToUtc(zone, day, clock, prefer) {
    const wall = Date.parse(`${day}T${clock}:00Z`);
    const offsets = [offset(zone, wall - DAY), offset(zone, wall + DAY)];
    const hits = offsets.map((o) => wall - o).filter((t) => wallClock(zone, t) === wall);
    if (hits.length) return prefer === "later" ? Math.max(...hits) : Math.min(...hits);
    let lo = wall - Math.max(...offsets) - HOUR, hi = wall - Math.min(...offsets) + HOUR;
    const before = offset(zone, lo);
    while (hi - lo > 1000) {
      const mid = Math.floor((lo + hi) / 2000) * 1000;
      if (offset(zone, mid) === before) lo = mid; else hi = mid;
    }
    return hi;
  }

  const addDays = (night, n) => new Date(Date.parse(night + "T00:00Z") + n * DAY).toISOString().slice(0, 10);
  const weekday = (night) => new Date(night + "T00:00Z").getUTCDay();
  const afterNoon = (clock) => Number(clock.slice(0, 2)) >= 12;
  const instant = (site, night, clock, prefer) =>
    localToUtc(site.zone, afterNoon(clock) ? night : addDays(night, 1), clock, prefer);

  function tonight(city, now) {
    const local = new Date(wallClock(cities.get(city).zone, now));
    return addDays(local.toISOString().slice(0, 10), local.getUTCHours() < 12 ? -1 : 0);
  }

  const windows = new Map();                    // a year of nights is asked for on every redraw
  function windowOf(fields, night) {
    const key = [fields.city, night, fields.start, fields.end].join();
    if (!windows.has(key)) {
      const site = cities.get(fields.city);
      const start = instant(site, night, fields.start, "later");
      const end = Math.max(start, instant(site, night, fields.end, "earlier"));
      windows.set(key, { start, end, hours: (end - start) / HOUR, nightHours: nightHours(site, start, end) });
    }
    return windows.get(key);
  }

  function sunTimes(city, night) {
    const site = cities.get(city), noon = localToUtc(site.zone, night, "12:00", "later");
    const crossings = sunCrossings(site, noon, noon + DAY);
    const set = crossings.find((c) => c.down);
    const rise = set && crossings.find((c) => !c.down && c.at > set.at);
    return { sunset: set ? set.at : null, sunrise: rise ? rise.at : null };
  }

  // ---------------------------------------------------------------- how times read
  const formatTime = (ms, city, locale) => new Intl.DateTimeFormat(locale,
    { timeZone: cities.get(city).zone, hour: "numeric", minute: "2-digit" }).format(ms).replace(/\u202f/g, " ");
  const formatNight = (night, options, locale) => new Intl.DateTimeFormat(locale,
    Object.assign({ timeZone: "UTC" }, options || { weekday: "short", month: "short", day: "numeric" }))
    .format(Date.parse(night + "T00:00Z"));
  const round = (x, digits) => Number(x.toFixed(digits));
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // ---------------------------------------------------------------- a light
  const TEXT = ["label", "location", "circuit", "owner", "preserve", "rollback", "evidence", "how", "power_basis"];
  const FLAGS = ["authorized", "existing_control", "service_reviewed", "baseline_on"];
  const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

  function cleanText(value, name) {
    if (typeof value !== "string" || value.length > 2000 || /[\u0000-\u001f]/.test(value.trim())) {
      throw new Error(`${name}: use one line of text, at most 2,000 characters.`);
    }
    return value.trim();
  }

  // The settings as stored: known keys only, right types. Missing answers are fine; see reasons().
  function cleanFields(raw) {
    if (!raw || typeof raw !== "object") throw new Error("The light has no settings.");
    if (!cities.has(raw.city)) throw new Error("Choose a city from the list.");
    if (raw.kind !== "switch_off" && raw.kind !== "close_blinds") throw new Error("Choose a switch or blinds.");
    const out = { city: raw.city, kind: raw.kind };
    for (const key of TEXT) out[key] = cleanText(raw[key], key);
    for (const key of FLAGS) {
      if (typeof raw[key] !== "boolean") throw new Error(`${key}: answer yes or no.`);
      out[key] = raw[key];
    }
    for (const key of ["start", "end"]) {
      if (typeof raw[key] !== "string" || !CLOCK.test(raw[key])) throw new Error(`${key}: choose a time.`);
      out[key] = raw[key];
    }
    if (!Array.isArray(raw.days) || raw.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new Error("Choose nights of the week.");
    }
    out.days = [0, 1, 2, 3, 4, 5, 6].filter((d) => raw.days.includes(d));
    if (raw.watts !== null && !(typeof raw.watts === "number" && raw.watts >= 0 && raw.watts <= 1e7)) {
      throw new Error("Watts: use a number from 0 to 10,000,000, or leave it blank.");
    }
    out.watts = raw.watts;
    return out;
  }

  // What is still missing before this light can be asked of anyone. Empty means ready.
  function reasons(raw) {
    const f = cleanFields(raw), blinds = f.kind === "close_blinds";
    const sinceNoon = (clock) => mod(Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) - 720, 1440);
    return [
      [f.label, "Name the light."],
      [f.location, "Say where it is."],
      [f.circuit, blinds ? "Say which blinds." : "Say which switch or timer controls it."],
      [f.existing_control, blinds ? "Confirm the blinds are already there." : "Confirm there is already a switch or timer for it."],
      [sinceNoon(f.end) > sinceNoon(f.start), "Set an end time later the same night. A night runs from noon to noon."],
      [f.days.length, "Choose at least one night of the week."],
      [f.evidence, "Say how you know it is on during these hours now."],
      [blinds || f.baseline_on, "Confirm it would otherwise stay on for these hours."],
      [f.owner && f.authorized, "Name who does it, and get the owner’s or manager’s agreement."],
      [f.service_reviewed && f.preserve, "Say which light must stay on, and confirm people still have the light they need."],
      [f.rollback, "Say how to put it back if there is a problem."],
      [f.how, "Say how you will check it each morning."],
    ].filter(([ok]) => !ok).map(([, reason]) => reason);
  }

  // One answer changed. The owner agreed to, and someone thought through, this light at these hours: changing
  // any of that asks them again.
  function change(fields, key, value) {
    const out = Object.assign({}, fields, { [key]: value });
    if (["city", "kind", "location", "circuit", "start", "end", "days"].includes(key) && String(fields[key]) !== String(value)) {
      out.authorized = out.service_reviewed = out.baseline_on = false;
    }
    return out;
  }

  // A switch belongs to one running light, so its hours and electricity are counted once.
  function refuseDuplicate(id, fields, others) {
    const place = (f) => [f.city, f.location, f.circuit].map((x) => x.trim().toLowerCase()).join("\n");
    const twin = (others || []).find((l) => l.id !== id && current(l).active && fields.circuit && place(current(l)) === place(fields));
    if (twin) throw new Error(`“${current(twin).label}” already uses this switch or these blinds. Edit that one, or stop it first.`);
  }

  // The next night whose window has not begun: when a new light, an edit or a stop takes effect.
  function firstNight(fields, now) {
    const night = tonight(fields.city, now);
    return windowOf(fields, night).start > now ? night : addDays(night, 1);
  }

  function withVersion(light, version) {
    return { id: light.id, versions: light.versions.filter((v) => v.from < version.from).concat(version) };
  }
  const current = (light) => light.versions[light.versions.length - 1];

  function saveLight(light, raw, now, id, others) {
    const fields = cleanFields(raw);
    const active = light ? current(light).active : true;
    if (active) refuseDuplicate(id, fields, others);
    // An edit waits for the later of the old and new windows, so it cannot reach into one already under way.
    const from = [fields].concat(light ? current(light) : []).map((f) => firstNight(f, now)).sort().pop();
    return withVersion(light || { id, versions: [] }, Object.assign({ from, active }, fields));
  }

  function setActive(light, active, now, others) {
    const last = current(light);
    if (active) refuseDuplicate(light.id, last, others);
    return withVersion(light, Object.assign({}, last, { from: firstNight(last, now), active }));
  }

  // ---------------------------------------------------------------- nights
  const readiness = new WeakMap();
  function isReady(version) {
    if (!readiness.has(version)) readiness.set(version, reasons(version).length === 0);
    return readiness.get(version);
  }

  // The settings that ask for a switch-off on `night`, or null.
  function plannedFor(light, night) {
    let version = null;
    for (const v of light.versions) if (v.from <= night) version = v;
    return version && version.active && isReady(version) && version.days.includes(weekday(night)) ? version : null;
  }

  // Every planned night whose window has ended, oldest first, and what it earned.
  function nights(light, checks, now) {
    const recorded = new Map(checks.filter((c) => c.light_id === light.id).map((c) => [c.night, c]));
    const out = [], last = new Date(now + DAY).toISOString().slice(0, 10);
    for (let night = light.versions[0].from; night <= last; night = addDays(night, 1)) {
      const version = plannedFor(light, night);
      if (!version) continue;
      const { start, end, nightHours: whole } = windowOf(version, night);
      if (end > now) continue;
      const check = recorded.get(night) || null;
      const state = check ? check.status : now - end <= CHECK_DAYS * DAY ? "waiting" : "missed";
      const from = state === "done" ? Date.parse(check.started_at) : end;
      const to = state === "done" ? Date.parse(check.ended_at) : end;
      const hours = from === start && to === end ? whole : nightHours(cities.get(version.city), from, to);
      const metered = version.kind === "switch_off" && version.watts !== null && version.power_basis;
      out.push({ light_id: light.id, night, start, end, kind: version.kind, city: version.city, state, check, hours,
        kwh: state === "done" && metered ? version.watts * hours / 1000 : null });
    }
    return out;
  }

  // The next `count` windows, starting with one already under way.
  function planned(light, now, count) {
    const out = [];
    let night = tonight(current(light).city, now);
    for (let i = 0; i < 7 * count + 8 && out.length < count; i++, night = addDays(night, 1)) {
      const version = plannedFor(light, night);
      if (!version) continue;
      const { start, end } = windowOf(version, night);
      if (end > now) out.push({ light_id: light.id, night, start, end, underway: start <= now, version });
    }
    return out;
  }
  const upcoming = (light, now) => planned(light, now, 1)[0] || null;
  // Under way, or beginning on today's date there. At breakfast "tonight" already means this evening.
  const isTonight = (next, now) => next.underway || next.night === tonight(next.version.city, now + DAY / 2);

  function makeCheck(light, night, given, now) {
    const version = plannedFor(light, night);
    if (!version) throw new Error("Nothing was planned for that night.");
    const { start, end } = windowOf(version, night);
    const time = (t) => formatTime(t, version.city);
    if (now < end) throw new Error(`This window runs until ${time(end)}. Check it after that.`);
    if (now - end > CHECK_DAYS * DAY) throw new Error("A night can be checked for 7 days. This one stays “not checked”.");
    if (!["done", "skipped", "problem"].includes(given.status)) throw new Error("Choose done, skipped or problem.");
    const by = cleanText(given.by || "", "Checked by"), note = cleanText(given.note || "", "Note");
    if (!by) throw new Error("Say who checked.");
    if (given.status === "problem" && !note) throw new Error("Say what happened.");
    let from = null, to = null;
    if (given.status === "done") {
      const site = cities.get(version.city);
      from = given.from ? instant(site, night, given.from, "later") : start;
      to = given.to ? instant(site, night, given.to, "earlier") : end;
      if (from < start || to > end || from >= to) {
        throw new Error(`Use times between ${time(start)} and ${time(end)}, earlier one first.`);
      }
    }
    const iso = (t) => (t === null ? null : new Date(t).toISOString());
    return { light_id: light.id, night, status: given.status, by, how: version.how, note,
      started_at: iso(from), ended_at: iso(to), recorded_at: iso(now) };
  }

  function summary(lights, checks, now) {
    const s = { nights: 0, done: 0, skipped: 0, problem: 0, waiting: 0, missed: 0, hours: 0, blindHours: 0, kwh: 0,
      unquantified: 0, first: null, last: null };
    for (const n of [].concat(lights).flatMap((light) => nights(light, checks, now))) {
      s.nights += 1;
      s[n.state] += 1;
      s[n.kind === "switch_off" ? "hours" : "blindHours"] += n.hours;
      s.kwh += n.kwh || 0;
      if (n.state === "done" && n.kind === "switch_off" && n.kwh === null) s.unquantified += 1;
      if (!s.first || n.night < s.first) s.first = n.night;
      if (!s.last || n.night > s.last) s.last = n.night;
    }
    return s;
  }

  // ---------------------------------------------------------------- backups
  const NIGHT = /^2(?:0\d\d|100)-\d\d-\d\d$/;
  const isNight = (s) => typeof s === "string" && NIGHT.test(s) && !Number.isNaN(Date.parse(s + "T00:00Z"))
    && addDays(s, 0) === s;
  const emptyState = () => ({ schema: SCHEMA, lights: [], checks: [] });

  // A backup file as state, rebuilt from what the rules accept. Anything else is refused, whole.
  function parseBackup(text, now) {
    const need = (ok, what) => { if (!ok) throw new Error(what); };
    let raw;
    try { raw = JSON.parse(text); } catch (e) { throw new Error("This file isn’t a Nocturne backup: it can’t be read as JSON."); }
    try {
      need(raw && raw.schema === SCHEMA && Array.isArray(raw.lights) && Array.isArray(raw.checks),
        "it isn’t one saved from this page.");
      need(raw.lights.length <= 200 && raw.checks.length <= 100000, "it holds too many entries.");
      const byId = new Map();
      for (const l of raw.lights) {
        need(l && typeof l.id === "string" && /^[\w-]{1,64}$/.test(l.id) && !byId.has(l.id), "a light has a missing or repeated ID.");
        need(Array.isArray(l.versions) && l.versions.length, "a light has no settings.");
        const versions = l.versions.map((v, i) => {
          need(v && isNight(v.from) && (!i || l.versions[i - 1].from < v.from), "a light’s dates are damaged.");
          need(typeof v.active === "boolean", "a light doesn’t say whether it is in use.");
          return Object.assign({ from: v.from, active: v.active }, cleanFields(v));
        });
        byId.set(l.id, { id: l.id, versions });
      }
      const seen = new Set();
      const instantOf = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(s) ? Date.parse(s) : NaN);
      const checks = raw.checks.map((c) => {
        const light = c && byId.get(c.light_id);
        need(light && isNight(c.night), "a check belongs to no light.");
        const name = `the check for ${formatNight(c.night, { month: "long", day: "numeric", year: "numeric" })}`;
        need(!seen.has(c.light_id + c.night), `${name} appears twice.`);
        seen.add(c.light_id + c.night);
        const recorded = instantOf(c.recorded_at);
        need(recorded <= now + DAY, `${name} has a damaged or future date.`);
        let made;
        try { made = makeCheck(light, c.night, { status: c.status, by: c.by, note: c.note }, recorded); }
        catch (e) { throw new Error(`${name} is incomplete or damaged. (${e.message})`); }
        const window = windowOf(plannedFor(light, c.night), c.night);
        if (c.status === "done") {
          const from = instantOf(c.started_at), to = instantOf(c.ended_at);
          need(from >= window.start && to <= window.end && from < to, `${name} has times outside its window.`);
          made.started_at = new Date(from).toISOString();
          made.ended_at = new Date(to).toISOString();
        }
        made.how = cleanText(c.how, "How it was checked");
        return made;
      });
      return { schema: SCHEMA, lights: [...byId.values()], checks };
    } catch (e) {
      throw new Error(`This backup can’t be used: ${e.message}`);
    }
  }

  // ---------------------------------------------------------------- calendar
  const stampLocal = (zone, ms) => new Date(wallClock(zone, ms)).toISOString().replace(/[-:]|\.\d+Z/g, "");
  const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

  // The two moments of a routine, with the first date and the repeat for each.
  function reminders(light, now) {
    const v = current(light), blinds = v.kind === "close_blinds";
    let night = null;
    if (v.active && isReady(v)) {
      night = [v.from, firstNight(v, now)].sort().pop();
      while (!v.days.includes(weekday(night))) night = addDays(night, 1);
    }
    if (!night) throw new Error("Finish setting up this light, then add its reminders.");
    const w = windowOf(v, night), zone = cities.get(v.city).zone;
    const repeat = (clock) => {
      if (v.days.length === 7) return "RRULE:FREQ=DAILY";
      const days = v.days.map((d) => (d + (afterNoon(clock) ? 0 : 1)) % 7);
      return "RRULE:FREQ=WEEKLY;BYDAY=" + [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DAYS[d]).join(",");
    };
    return [
      { id: "start", at: w.start, zone, repeat: repeat(v.start), title: (blinds ? "Close blinds: " : "Switch off: ") + v.label,
        text: `Keep on: ${v.preserve}. If someone still needs this light, leave it and mark the night skipped.` },
      { id: "check", at: w.end, zone, repeat: repeat(v.end),
        title: (blinds ? "Check blinds stayed closed: " : "Check it stayed off: ") + v.label,
        text: `How: ${v.how}. Put it back: ${v.rollback}. Record the night in Nocturne.` },
    ];
  }

  const icsText = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  function icsFold(line) {                       // RFC 5545: at most 75 octets, continued with a space
    const size = (s) => new TextEncoder().encode(s).length, out = [];
    let cur = "";
    for (const ch of line) {
      if (size(cur + ch) > 75) { out.push(cur); cur = " "; }
      cur += ch;
    }
    return out.concat(cur);
  }

  // VTIMEZONE from a POSIX rule such as EST5EDT,M3.2.0,M11.1.0
  function icsZone(site) {
    const [names, ...changes] = site.rule.split(",");
    const m = /^(?:<[^>]+>|[A-Za-z]+)([+-]?)(\d+)(?::(\d+))?(.*)$/.exec(names);
    const standard = (m[1] === "-" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3] || 0));      // minutes east of UTC
    const utc = (min) => (min < 0 ? "-" : "+") + String(Math.floor(Math.abs(min) / 60)).padStart(2, "0")
      + String(Math.abs(min) % 60).padStart(2, "0");
    const part = (kind, from, to, start, rule) => [`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${utc(from)}`,
      `TZOFFSETTO:${utc(to)}`, ...rule, `END:${kind}`];
    const change = (kind, from, to, text) => {
      const [, month, week, day, time] = /^M(\d+)\.(\d)\.(\d)(?:\/(\d+))?$/.exec(text).map(Number);
      const hour = Number.isNaN(time) ? 2 : time, late = hour >= 24 ? 1 : 0;     // "Saturday 24:00" is Sunday 00:00
      const by = late ? `BYMONTHDAY=${[...Array(7).keys()].map((i) => (week - 1) * 7 + 2 + i).join(",")};BYDAY=${DAYS[(day + 1) % 7]}`
        : `BYDAY=${week === 5 ? "-1" : week}${DAYS[day]}`;
      const monthEnd = new Date(Date.UTC(2020, month, 0)), first = new Date(Date.UTC(2020, month - 1, 1));
      const date = week === 5 ? monthEnd.getUTCDate() - mod(monthEnd.getUTCDay() - day, 7)
        : 1 + mod(day - first.getUTCDay(), 7) + (week - 1) * 7;
      const start = new Date(Date.UTC(2020, month - 1, date, hour)).toISOString().replace(/[-:]|\.\d+Z/g, "");
      return part(kind, from, to, start, [`RRULE:FREQ=YEARLY;BYMONTH=${month};${by}`]);
    };
    const daylight = standard + 60;
    return ["BEGIN:VTIMEZONE", `TZID:${site.zone}`,
      ...(changes.length ? [...change("DAYLIGHT", standard, daylight, changes[0]), ...change("STANDARD", daylight, standard, changes[1])]
        : part("STANDARD", standard, standard, "20200101T000000", [])), "END:VTIMEZONE"];
  }

  function calendar(light, now) {
    const v = current(light), stamp = new Date(now).toISOString().replace(/[-:]|\.\d+/g, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nocturne//Tonight//EN", "CALSCALE:GREGORIAN",
      ...icsZone(cities.get(v.city))];
    for (const r of reminders(light, now)) {
      lines.push("BEGIN:VEVENT", `UID:${light.id}-${r.id}@nocturne`, `DTSTAMP:${stamp}`, `SEQUENCE:${light.versions.length - 1}`,
        `DTSTART;TZID=${r.zone}:${stampLocal(r.zone, r.at)}`, "DURATION:PT5M", r.repeat, `SUMMARY:${icsText(r.title)}`,
        `LOCATION:${icsText(v.location)}`, `DESCRIPTION:${icsText(r.text)}`, "BEGIN:VALARM", "ACTION:DISPLAY",
        `DESCRIPTION:${icsText(r.title)}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
    }
    return lines.concat("END:VCALENDAR").flatMap(icsFold).join("\r\n") + "\r\n";
  }

  // For phones that can't open a calendar file. Only the light's name and times go to Google.
  function googleLinks(light, now) {
    return reminders(light, now).map((r) => ({ id: r.id, title: r.title,
      url: "https://calendar.google.com/calendar/render?action=TEMPLATE" + Object.entries({ text: r.title,
        dates: `${stampLocal(r.zone, r.at)}/${stampLocal(r.zone, r.at + 5 * 60e3)}`, ctz: r.zone, recur: r.repeat })
        .map(([k, x]) => `&${k}=${encodeURIComponent(x)}`).join("") }));
  }

  // ---------------------------------------------------------------- words to pass on
  function shareText(lights, checks, now) {
    const lines = [];
    for (const light of lights) {
      const s = summary(light, checks, now), v = current(light);
      if (!s.nights) continue;
      const day = (night) => formatNight(night, { month: "short", day: "numeric", year: "numeric" });
      const parts = [`${v.label}, ${cities.get(v.city).name}: ${v.kind === "switch_off" ? "off" : "blinds closed"} on ${s.done} of ${count(s.nights, "night", "nights")}, ${day(s.first)}${s.last === s.first ? "" : ` to ${day(s.last)}`}.`];
      if (s.done) parts.push(`${round(s.hours + s.blindHours, 1)} hours of night.`);
      if (s.kwh) parts.push(`Electricity saved: about ${round(s.kwh, 1)} kWh, estimated from its wattage.`);
      if (s.waiting) parts.push(`${s.waiting} waiting for a check.`);
      const uncounted = s.skipped + s.problem + s.missed;
      if (uncounted) parts.push(`${uncounted} not counted (${[[s.skipped, "skipped"], [s.problem, "with a problem"], [s.missed, "never checked"]]
        .filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(", ")}).`);
      lines.push(parts.join(" "));
    }
    return lines.concat("Self-reported with Nocturne. These are switch-off records and estimates, not a measurement of the sky.").join("\n\n");
  }

  // A message to whoever controls a light that isn't yours. Nothing is sent or counted.
  function requestDraft(raw) {
    const site = cities.get(raw.city);
    if (!site) throw new Error("Choose a city from the list.");
    const [label, location, evidence] = ["label", "location", "evidence"].map((k) => cleanText(raw[k] || "", k));
    if (!label || !location) throw new Error("Name the light and say where it is.");
    const routes = {
      city: [site.key === "dc" ? "DC 311, streetlight repair: https://311.dc.gov/" : `The streetlight or 311 service for ${site.name}.`,
        "Please check how this light is working and aimed, and whether it can be shielded or dimmed. Please keep the road and sidewalk safely lit."],
      public: ["The facilities office of the agency that runs the building.",
        "Could you review whether this light is needed all night, and use the controls already there to switch it off or close the blinds when it isn’t?"],
      private: ["The building’s owner or manager.",
        "Could we look at this light together and agree on hours when it can be off, keeping any light people need?"],
    };
    if (!routes[raw.authority]) throw new Error("Say who controls the light.");
    const [route, ask] = routes[raw.authority];
    return [`Send to: ${route}`, "", `Light: ${label}`, `Where: ${location}`, `What I saw: ${evidence || "(add the date, the time and what the light reaches)"}`,
      "", ask].join("\n");
  }

  return { SCHEMA, SITES, CHECK_DAYS, solarElevation, tonight, windowOf, sunTimes, formatTime, formatNight, reasons, change, firstNight,
    saveLight, setActive, nights, planned, upcoming, isTonight, makeCheck, summary, emptyState, parseBackup, calendar, googleLinks, shareText,
    requestDraft };
});
