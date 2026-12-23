# DC Tonight on the web: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** a no-install page where building staff set up, repeat, check and show a nightly switch-off.

**Architecture:** a static folder, `tonight/`, on the existing site. `engine.js` holds every rule as pure
functions and runs in Node for tests; `app.js` only draws screens and stores state in `localStorage`.
Python stays the reference: `tests/test_web_tonight.py` compares the two.

**Tech stack:** plain JavaScript, HTML and CSS; pytest driving Node 22. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-tonight-web-design.md`

## Global constraints

- No third-party request; content policy `default-src 'none'`, own scripts and styles only.
- User text reaches the page as text, never as markup.
- Python behaviour, file formats and hosted examples unchanged. Python 3.10+.
- Every claim shown is an estimate or self-reported; no sky-brightness claim.

## Review focus

1. Windows across a clock change: never a longer credited window than the clock ran.
2. Summer mornings and polar seasons: no credit for daylight; no crash without a sunset.
3. An edit or a stop after nights were recorded: old nights keep their old hours and watts.
4. A damaged or hand-edited backup: refused with a reason, current record untouched.
5. Storage blocked or full: the page says so instead of silently losing a check.

## State

```
{schema: "nocturne-routine/1", lights: [{id, versions: [{from, active, ...fields}]}], checks: [check]}
fields: city kind label location circuit owner start end days[0-6, 0=Sunday] preserve rollback evidence how
        power_basis watts authorized existing_control service_reviewed baseline_on
check:  {light_id, night, status: done|skipped|problem, by, how, note, started_at, ended_at, recorded_at}
```

`kind` is `switch_off` or `close_blinds`. A night is named by its evening and runs noon to noon.

### Task 1: rules (`tonight/engine.js`, `tests/test_web_tonight.py`, `tests/web_tonight_driver.js`)

- [ ] Tests, each failing first:
  - `SITES` equals `vdl7.sites.SITES` (key, name, position, zone, rule).
  - `solarElevation` within 1e-6° of Python; `darkMinutes` within 1 min of `night_bounds` for every city and month.
  - `reasons(fields)` is empty exactly when Python's `plan()` says `owner_ready`, over every single missing item.
  - A done check gives the kWh and hours of Python's `reconcile()` for a window inside the night, both kinds.
  - Clock-change nights in 2026: 22:00–06:00 gives 7 h in March and 9 h in November; 02:30 ends resolve short.
  - June 06:00 end stops at sunrise; Tromsø gives 0 in June and the full window in December.
  - Unknown watts → `kwh` null and counted unquantified; blinds → no kWh; skipped, problem, unchecked → 0.
  - Checks: refused before the window ends and after 7 days; name required; problem needs a note.
  - Edit after recorded nights leaves their totals; stop and start again leave a gap that is not "missed".
  - Backup round-trips; each corruption is refused with a message.
  - Calendar: `dateutil` reads each city's VTIMEZONE and agrees with `zoneinfo` 2026–2030; day-shift for
    after-midnight starts; lines ≤ 75 octets.
- [ ] Implement, run, commit.

### Task 2: page (`tonight/index.html`, `tonight/style.css`, `tonight/app.js`)

- [ ] Screens by hash: `#/` home, `#/new/1..4` set-up, `#/light/<id>` record, `#/light/<id>/edit/1..4`,
      `#/sheet` printable sheet, `#/request` draft for a light you don't control.
- [ ] Home order: checks waiting, tonight, record, then add, share, backup.
- [ ] Drive it in Chromium at phone and desktop size: full set-up, reload, check, undo, edit, stop,
      backup, restore, bad backup, blocked storage, `file://`. Commit.

### Task 3: connect it (`index.html`, `vercel.json`, `vdl7/planner.html`, `vdl7/tonight.html`, docs)

- [ ] Tests: homepage links to `tonight/index.html` and the owner page; both installed-only pages link to it.
- [ ] `/tonight` redirects to `/tonight/index.html`, so relative files resolve.
- [ ] README, `docs/TONIGHT.md`, `docs/CLAIMS.md` describe it, with its limits. Full suite; commit.
