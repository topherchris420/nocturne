"""The web version of DC Tonight (tonight/engine.js) against the Python it follows.

The page keeps a nightly routine in the visitor's browser, so its rules are written in
JavaScript. Where Python already has the rule (solar clock, cities, what makes an action
owner-ready, what a completed night earns) these tests require the same answer. The rest pins
what only the routine has: repeating nights, checks, edits, backups and the recurring calendar.
Skipped where Node.js is not installed.
"""
from __future__ import annotations

import copy
import io
import json
import shutil
import subprocess
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from vdl7 import tonight
from vdl7.clock import SUNRISE_ELEVATION_DEG, night_bounds, solar_elevation_exact
from vdl7.sites import SITES

NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="Node.js is not installed")
DRIVER = Path(__file__).with_name("web_tonight_driver.js")
UTC = timezone.utc
DC = "America/New_York"


def run(calls):
    done = subprocess.run([NODE, str(DRIVER)], input=json.dumps(calls), capture_output=True, text=True,
                          encoding="utf-8", timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def call(name, *args):
    result = run([[name, *args]])[0]
    assert "error" not in result, result["error"]
    return result["ok"]


def fails(name, *args):
    result = run([[name, *args]])[0]
    assert "error" in result, f"{name} should have refused, returned {result['ok']!r}"
    return result["error"]


def ms(local, zone=DC):
    return round(datetime.fromisoformat(local).replace(tzinfo=ZoneInfo(zone)).timestamp() * 1000)


def light_fields(**changes):
    return dict({"city": "dc", "kind": "switch_off", "label": "Front sign", "location": "Side door, first floor",
                 "circuit": "Panel B, switch 4", "owner": "Closing manager", "start": "22:00", "end": "06:00",
                 "days": [0, 1, 2, 3, 4, 5, 6], "preserve": "Exit signs and the entrance light",
                 "rollback": "Turn switch 4 back on", "evidence": "On at midnight, December 18",
                 "how": "Look at the sign at opening", "power_basis": "Nameplate on the transformer", "watts": 600,
                 "authorized": True, "existing_control": True, "service_reviewed": True, "baseline_on": True}, **changes)


def routine(now="2026-12-01T15:00", **changes):
    fields = light_fields(**changes)
    return call("saveLight", None, fields, ms(now, SITES[fields["city"]].iana), "sign")


def check(light, night, now, zone=DC, **changes):
    given = dict({"status": "done", "by": "Sam"}, **changes)
    return call("makeCheck", light, night, given, ms(now, zone))


# ------------------------------------------------------------ the clock and the Sun
def test_the_cities_are_the_ones_python_knows():
    assert call("SITES") == [{"key": s.key, "name": s.name, "lat": s.lat, "lon": s.lon, "zone": s.iana, "rule": s.tz}
                             for s in SITES.values()]


def test_solar_elevation_matches_python():
    times = [datetime(2026, m, 3 * m % 28 + 1, (7 * m) % 24, 13, tzinfo=UTC) for m in range(1, 13)]
    cases = [(s, t) for s in SITES.values() for t in times]
    got = run([["solarElevation", s.lat, s.lon, round(t.timestamp() * 1000)] for s, t in cases])
    for (s, t), r in zip(cases, got):
        assert r["ok"] == pytest.approx(solar_elevation_exact(s.lat, s.lon, t), abs=1e-6), (s.key, t)


def test_a_window_counts_only_the_time_between_sunset_and_sunrise():
    cases = [(s, date(2026, m, 11)) for s in SITES.values() for m in range(1, 13)]
    got = run([["windowOf", light_fields(city=s.key, start="19:00", end="08:00"), d.isoformat()] for s, d in cases])
    seen_polar = 0
    for (s, d), r in zip(cases, got):
        zone = ZoneInfo(s.iana)
        start = datetime(d.year, d.month, d.day, 19, tzinfo=zone)
        end = datetime.combine(d + timedelta(days=1), datetime.min.time(), zone).replace(hour=8)
        dusk, dawn = night_bounds(s.lat, s.lon, d, SUNRISE_ELEVATION_DEG, s.tz)
        if dusk is None or dawn is None:
            seen_polar += 1
            up = solar_elevation_exact(s.lat, s.lon, start.astimezone(UTC)) > SUNRISE_ELEVATION_DEG
            expected = 0 if up else (end.astimezone(UTC) - start.astimezone(UTC)).total_seconds() / 3600
        else:
            expected = max(0, (min(end, dawn) - max(start, dusk)).total_seconds()) / 3600
        assert r["ok"]["nightHours"] == pytest.approx(expected, abs=1 / 60), (s.key, d)
    assert seen_polar >= 2                                    # Tromso's midnight sun and polar night are both in there


def test_a_summer_morning_earns_nothing_after_sunrise():
    w = call("windowOf", light_fields(), "2026-06-20")
    assert w["hours"] == 8
    assert w["nightHours"] == pytest.approx(7.71, abs=0.05)   # sunrise in Washington is 05:43


def test_polar_seasons_do_not_break_the_window():
    assert call("windowOf", light_fields(city="tromso"), "2026-06-20")["nightHours"] == 0
    assert call("windowOf", light_fields(city="tromso"), "2026-12-20")["nightHours"] == 8
    assert call("sunTimes", "tromso", "2026-06-20") == {"sunset": None, "sunrise": None}


@pytest.mark.parametrize("night, start, end, hours", [
    ("2026-03-07", "22:00", "06:00", 7), ("2026-10-31", "22:00", "06:00", 9),   # the clock changes inside the window
    ("2026-03-07", "22:00", "02:30", 4),                                        # 02:30 does not exist: stop at the change
    ("2026-03-07", "02:30", "05:00", 2),
    ("2026-10-31", "22:00", "01:30", 3.5),                                      # 01:30 happens twice: end at the first
    ("2026-10-31", "01:30", "05:00", 3.5),                                      # and start at the second
])
def test_clock_changes_never_add_time(night, start, end, hours):
    assert call("windowOf", light_fields(start=start, end=end), night)["hours"] == hours


def test_the_night_belongs_to_its_evening_until_noon_in_the_building_s_city():
    assert call("tonight", "dc", ms("2026-12-23T11:59")) == "2026-12-22"
    assert call("tonight", "dc", ms("2026-12-23T12:00")) == "2026-12-23"
    assert call("tonight", "auckland", ms("2026-12-23T12:00")) == "2026-12-23"   # 06:00 on the 24th there


def test_the_coming_evening_is_today_s_even_before_noon():
    light = routine()
    assert call("isTonight", call("upcoming", light, ms("2026-12-23T08:30")), ms("2026-12-23T08:30"))
    assert call("isTonight", call("upcoming", light, ms("2026-12-23T23:30")), ms("2026-12-23T23:30"))
    assert call("isTonight", call("upcoming", light, ms("2026-12-24T02:00")), ms("2026-12-24T02:00"))     # still under way
    fridays = routine(days=[5])                               # December 23, 2026 is a Wednesday
    assert not call("isTonight", call("upcoming", fridays, ms("2026-12-23T08:30")), ms("2026-12-23T08:30"))


# ------------------------------------------------------------ what makes a light ready
def python_action(fields):
    keep = ("kind", "label", "location", "circuit", "owner", "start", "end", "preserve", "rollback", "evidence",
            "power_basis", "watts", "authorized", "existing_control", "service_reviewed", "baseline_on")
    return dict({k: fields[k] for k in keep}, id="sign", authority="private")


def python_plan(fields, night="2026-12-02"):
    return tonight.plan({"schema": tonight.SCHEMA, "title": "t", "synthetic": False, "night_of": night,
                         "actions": [python_action(fields)]})


@pytest.mark.parametrize("kind", ["switch_off", "close_blinds"])
def test_a_light_is_ready_exactly_when_python_says_so(kind):
    cases = [{}] + [{k: ""} for k in ("circuit", "owner", "preserve", "rollback", "evidence", "power_basis")]
    cases += [{k: False} for k in ("authorized", "existing_control", "service_reviewed", "baseline_on")] + [{"watts": None}]
    variants = [light_fields(kind=kind, **c) for c in cases]
    outcomes = set()
    for changed, fields, r in zip(cases, variants, run([["reasons", f] for f in variants])):
        ready = python_plan(fields)["actions"][0]["status"] == "owner_ready"
        assert (r["ok"] == []) == ready, (changed, r["ok"])
        outcomes.add(ready)
    assert outcomes == {True, False}


@pytest.mark.parametrize("changes, word", [
    ({"label": " "}, "name"), ({"location": ""}, "where"), ({"how": ""}, "check"), ({"days": []}, "night"),
    ({"start": "06:00", "end": "22:00"}, "end"), ({"start": "22:00", "end": "22:00"}, "end"),
])
def test_the_routine_also_needs_a_name_a_place_a_morning_check_and_nights(changes, word):
    reasons = call("reasons", light_fields(**changes))
    assert len(reasons) == 1 and word in reasons[0].lower()


@pytest.mark.parametrize("changes", [{"watts": -1}, {"watts": 1e8}, {"watts": "600"}, {"kind": "street"},
                                     {"city": "atlantis"}, {"start": "25:00"}, {"days": [7]}, {"label": "x" * 2001},
                                     {"authorized": "yes"}])
def test_values_that_make_no_sense_are_refused(changes):
    fails("saveLight", None, light_fields(**changes), ms("2026-12-01T15:00"), "sign")


# ------------------------------------------------------------ the routine
def test_a_light_set_up_before_tonight_s_window_starts_tonight():
    assert routine("2026-12-01T21:59")["versions"][0]["from"] == "2026-12-01"
    assert routine("2026-12-01T22:01")["versions"][0]["from"] == "2026-12-02"
    assert routine("2026-12-02T03:00")["versions"][0]["from"] == "2026-12-02"


def test_only_the_chosen_nights_are_expected():
    light = routine(days=[1, 5])                              # Mondays and Fridays; December 1, 2026 is a Tuesday
    nights = call("nights", light, [], ms("2026-12-15T12:00"))
    assert [n["night"] for n in nights] == ["2026-12-04", "2026-12-07", "2026-12-11", "2026-12-14"]


def test_an_unready_light_expects_nothing():
    light = routine(authorized=False)
    assert call("nights", light, [], ms("2026-12-10T12:00")) == []
    assert call("upcoming", light, ms("2026-12-10T12:00")) is None


def test_what_is_next_and_what_is_under_way():
    light = routine()
    before, during = (call("upcoming", light, ms(t)) for t in ("2026-12-10T15:00", "2026-12-10T23:00"))
    assert (before["night"], before["underway"]) == ("2026-12-10", False)
    assert (during["night"], during["underway"]) == ("2026-12-10", True)
    assert before["start"] == ms("2026-12-10T22:00") and before["end"] == ms("2026-12-11T06:00")


def test_the_closing_sheet_lists_the_coming_nights():
    light = routine(days=[1, 5])
    coming = call("planned", light, ms("2026-12-04T23:00"), 3)
    assert [(n["night"], n["underway"]) for n in coming] == [("2026-12-04", True), ("2026-12-07", False), ("2026-12-11", False)]
    assert call("planned", routine(authorized=False), ms("2026-12-04T23:00"), 3) == []


@pytest.mark.parametrize("kind", ["switch_off", "close_blinds"])
@pytest.mark.parametrize("window", [(None, None), ("23:15", "05:30")])
@pytest.mark.parametrize("power", [{}, {"watts": None}, {"power_basis": ""}])
def test_a_done_night_earns_what_python_s_receipt_earns(kind, window, power):
    fields = light_fields(kind=kind, **power)
    light = call("saveLight", None, fields, ms("2026-12-01T15:00"), "sign")
    given = {} if window[0] is None else {"from": window[0], "to": window[1]}
    done = check(light, "2026-12-02", "2026-12-03T08:00", **given)
    [night] = [n for n in call("nights", light, [done], ms("2026-12-03T08:00")) if n["night"] == "2026-12-02"]
    plan = python_plan(fields)
    receipt = {"plan_sha256": plan["plan_sha256"], "action_id": "sign", "status": "completed", "observer": "Sam",
               "evidence": "looked", "service_preserved": "yes", "no_rebound": "yes",
               "started_at": f"2026-12-02T{window[0] or '22:00'}:00-05:00",
               "ended_at": f"2026-12-03T{window[1] or '06:00'}:00-05:00"}
    project = {"schema": tonight.SCHEMA, "title": "t", "synthetic": False, "night_of": "2026-12-02",
               "actions": [python_action(fields)]}
    [row] = tonight.reconcile(project, [receipt])["records"]
    assert night["state"] == "done" and night["hours"] == pytest.approx(row["credited_hours"])
    assert night["kwh"] == (None if row["estimated_kwh"] is None else pytest.approx(row["estimated_kwh"]))


def test_only_done_nights_count():
    light, now = routine(), "2026-12-15T09:00"
    checks = [check(light, "2026-12-08", "2026-12-09T08:00"),
              check(light, "2026-12-09", "2026-12-10T08:00", status="skipped"),
              check(light, "2026-12-10", "2026-12-11T08:00", status="problem", note="Tenant needed the light")]
    s = call("summary", light, checks, ms(now))
    # December 1-14 have ended. 1-7 closed unrecorded; 11-14 can still be checked.
    assert {k: s[k] for k in ("nights", "done", "skipped", "problem", "waiting", "missed")} == {
        "nights": 14, "done": 1, "skipped": 1, "problem": 1, "waiting": 4, "missed": 7}
    assert s["hours"] == 8 and s["kwh"] == pytest.approx(4.8) and s["unquantified"] == 0


def test_unknown_power_is_listed_not_guessed():
    light = routine(watts=None)
    s = call("summary", light, [check(light, "2026-12-02", "2026-12-03T08:00")], ms("2026-12-03T09:00"))
    assert (s["hours"], s["kwh"], s["unquantified"]) == (8, 0, 1)


def test_a_check_opens_when_the_window_ends_and_closes_after_a_week():
    light, done = routine(), {"status": "done", "by": "Sam"}
    assert "until" in fails("makeCheck", light, "2026-12-02", done, ms("2026-12-03T05:59"))
    call("makeCheck", light, "2026-12-02", done, ms("2026-12-10T05:59"))
    assert "7 days" in fails("makeCheck", light, "2026-12-02", done, ms("2026-12-10T06:01"))


@pytest.mark.parametrize("given, word", [
    ({"status": "done", "by": " "}, "who"), ({"status": "problem", "by": "Sam"}, "happened"),
    ({"status": "finished", "by": "Sam"}, "done"), ({"status": "done", "by": "Sam", "from": "21:00", "to": "05:00"}, "between"),
    ({"status": "done", "by": "Sam", "from": "05:00", "to": "23:00"}, "between"),
])
def test_a_check_needs_a_name_a_reason_and_a_possible_time(given, word):
    assert word in fails("makeCheck", routine(), "2026-12-02", given, ms("2026-12-03T08:00")).lower()


def test_a_night_that_was_never_planned_cannot_be_checked():
    light = routine(days=[1])
    fails("makeCheck", light, "2026-12-02", {"status": "done", "by": "Sam"}, ms("2026-12-03T08:00"))


def test_editing_a_light_leaves_recorded_nights_alone():
    light = routine()
    checks = [check(light, "2026-12-02", "2026-12-03T08:00")]
    edited = call("saveLight", light, light_fields(watts=100, start="23:00", days=[1]), ms("2026-12-05T23:00"), "sign")
    before, after = (call("summary", x, checks, ms("2026-12-05T23:00")) for x in (light, edited))
    assert before == after and after["kwh"] == pytest.approx(4.8)
    later = [n["night"] for n in call("nights", edited, checks, ms("2026-12-16T12:00"))]
    assert later == [f"2026-12-0{d}" for d in range(1, 6)] + ["2026-12-07", "2026-12-14"]


def test_two_edits_before_the_window_leave_one_version():
    light = routine()
    for label in ("A", "B"):
        light = call("saveLight", light, light_fields(label=label), ms("2026-12-05T15:00"), "sign")
    assert [(v["from"], v["label"]) for v in light["versions"]] == [("2026-12-01", "Front sign"), ("2026-12-05", "B")]


def test_a_stopped_light_expects_nothing_until_it_starts_again():
    light = call("setActive", routine(), False, ms("2026-12-03T15:00"))
    assert call("upcoming", light, ms("2026-12-04T15:00")) is None
    light = call("setActive", light, True, ms("2026-12-08T15:00"))
    nights = [n["night"] for n in call("nights", light, [], ms("2026-12-10T12:00"))]
    assert nights == ["2026-12-01", "2026-12-02", "2026-12-08", "2026-12-09"]


@pytest.mark.parametrize("key, value", [("start", "21:00"), ("end", "07:00"), ("days", [1]), ("circuit", "Panel C"),
                                        ("location", "Roof"), ("kind", "close_blinds"), ("city", "nyc")])
def test_agreement_covers_only_what_was_agreed(key, value):
    changed = call("change", light_fields(), key, value)
    assert changed[key] == value
    assert [changed[k] for k in ("authorized", "service_reviewed", "baseline_on")] == [False, False, False]
    assert call("reasons", changed)                           # so it can't run until people confirm again


@pytest.mark.parametrize("key, value", [("start", "22:00"), ("watts", 100), ("how", "Timer log"), ("label", "Sign")])
def test_other_edits_keep_the_agreement(key, value):
    assert call("reasons", call("change", light_fields(), key, value)) == []


def test_one_switch_is_counted_once():
    first, now = routine(), ms("2026-12-01T15:00")
    same = light_fields(label="Sign again", circuit=" panel b, SWITCH 4")
    assert "Front sign" in fails("saveLight", None, same, now, "again", [first])
    call("saveLight", None, light_fields(circuit="Panel B, switch 5"), now, "other", [first])
    call("saveLight", first, light_fields(watts=50), now, "sign", [first])                  # itself is not a duplicate
    stopped = call("setActive", first, False, now)
    again = call("saveLight", None, same, now, "again", [stopped])
    assert "Sign again" in fails("setActive", stopped, True, now, [stopped, again])


# ------------------------------------------------------------ backups
def saved_state():
    light = routine()
    return {"schema": "nocturne-routine/1", "lights": [light],
            "checks": [check(light, "2026-12-02", "2026-12-03T08:00"),
                       check(light, "2026-12-03", "2026-12-04T08:00", status="skipped", note="Late event")]}


NOW = "2026-12-10T12:00"


def test_a_backup_comes_back_the_same():
    state = saved_state()
    assert call("parseBackup", json.dumps(state), ms(NOW)) == state


def corrupt(path, value):
    state = copy.deepcopy(saved_state())
    target = state
    for key in path[:-1]:
        target = target[key]
    if value is KeyError:
        del target[path[-1]]
    else:
        target[path[-1]] = value
    return json.dumps(state)


@pytest.mark.parametrize("path, value", [
    (["schema"], "nocturne-tonight/1"), (["lights"], None), (["lights", 0, "id"], ""), (["lights", 0, "versions"], []),
    (["lights", 0, "versions", 0, "from"], "2026-13-01"), (["lights", 0, "versions", 0, "from"], "1026-12-01"),
    (["lights", 0, "versions", 0, "watts"], "600"), (["lights", 0, "versions", 0, "label"], {"x": 1}),
    (["lights", 0, "versions", 0, "active"], KeyError), (["checks", 0, "light_id"], "other"),
    (["checks", 0, "night"], "2026-12-03"),                                    # recorded twice
    (["checks", 0, "status"], "perfect"), (["checks", 0, "by"], ""), (["checks", 0, "ended_at"], "2026-12-04T11:00:00.000Z"),
    (["checks", 0, "started_at"], "yesterday"), (["checks", 0, "recorded_at"], "2026-12-02T20:00:00.000Z"),
    (["checks", 0, "recorded_at"], "2027-01-02T20:00:00.000Z"),
])
def test_a_damaged_backup_is_refused(path, value):
    message = fails("parseBackup", corrupt(path, value), ms(NOW))
    assert "backup" in message.lower() and "undefined" not in message and "Cannot read" not in message


def test_a_damaged_check_is_named():
    assert "December 2" in fails("parseBackup", corrupt(["checks", 0, "by"], ""), ms(NOW))


@pytest.mark.parametrize("text", ["", "not json", "[]", "null", "{}"])
def test_a_file_that_is_not_a_backup_is_refused(text):
    assert "backup" in fails("parseBackup", text, ms(NOW)).lower()


# ------------------------------------------------------------ calendar, sharing, requests
def unfold(text):
    assert text.endswith("\r\n") and all(len(line.encode()) <= 75 for line in text.split("\r\n"))
    return text.replace("\r\n ", "").split("\r\n")


def test_the_calendar_repeats_on_the_chosen_nights():
    lines = unfold(call("calendar", routine(days=[1, 5], label="Sign; front, lobby"), ms("2026-12-01T15:00")))
    assert lines.count("BEGIN:VEVENT") == 2 and lines.count("BEGIN:VALARM") == 2
    assert "DTSTART;TZID=America/New_York:20261204T220000" in lines and "RRULE:FREQ=WEEKLY;BYDAY=MO,FR" in lines
    assert "DTSTART;TZID=America/New_York:20261205T060000" in lines and "RRULE:FREQ=WEEKLY;BYDAY=TU,SA" in lines
    assert "SUMMARY:Switch off: Sign\\; front\\, lobby" in lines


def test_a_start_after_midnight_lands_on_the_following_day():
    lines = unfold(call("calendar", routine(days=[5], start="00:30"), ms("2026-12-01T15:00")))
    assert "DTSTART;TZID=America/New_York:20261205T003000" in lines
    assert lines.count("RRULE:FREQ=WEEKLY;BYDAY=SA") == 2


def test_every_night_is_a_daily_event():
    assert unfold(call("calendar", routine(), ms("2026-12-01T15:00"))).count("RRULE:FREQ=DAILY") == 2


@pytest.mark.parametrize("key", list(SITES))
def test_the_calendar_carries_each_city_s_clock_changes(key):
    tz = pytest.importorskip("dateutil.tz")
    text = call("calendar", routine(city=key), ms("2026-12-01T15:00", SITES[key].iana))
    [name] = (reader := tz.tzical(io.StringIO(text.replace("\r\n ", "").replace("\r\n", "\n")))).keys()
    assert name == SITES[key].iana
    ours, real = reader.get(name), ZoneInfo(name)
    t = datetime(2026, 1, 1, 12)
    while t.year < 2031:                                      # a wall-clock noon and an evening, every day
        for local in (t, t.replace(hour=22)):
            assert local.replace(tzinfo=ours).utcoffset() == local.replace(tzinfo=real).utcoffset(), (key, local)
        t += timedelta(days=1)


def test_google_calendar_links_carry_the_same_repeat():
    links = call("googleLinks", routine(days=[1, 5]), ms("2026-12-01T15:00"))
    assert [x["url"].startswith("https://calendar.google.com/calendar/render?action=TEMPLATE&") for x in links] == [True, True]
    assert "dates=20261204T220000%2F20261204T220500" in links[0]["url"] and "ctz=America%2FNew_York" in links[0]["url"]
    assert "recur=RRULE%3AFREQ%3DWEEKLY%3BBYDAY%3DMO%2CFR" in links[0]["url"]
    assert "Panel" not in links[0]["url"]                     # only the label and the times go to Google


def test_the_shared_record_says_what_it_is():
    light = routine()
    text = call("shareText", [light], [check(light, "2026-12-02", "2026-12-03T08:00")], ms("2026-12-04T09:00"))
    assert "Front sign, Washington, DC: off on 1 of 3 nights" in text and "about 4.8 kWh" in text
    assert "1 not counted" not in text and "2 waiting for a check" in text
    assert "Self-reported" in text and "sky" in text
    assert "Side door" not in text and "Sam" not in text      # no address or names unless the person adds them


def test_a_light_you_do_not_control_becomes_a_request():
    asked = {"city": "dc", "authority": "city", "label": "Streetlight by the alley", "location": "1400 block, pole 12",
             "evidence": "Shines into a bedroom at 23:00"}
    draft = call("requestDraft", asked)
    assert "https://311.dc.gov/" in draft and "pole 12" in draft and "keep the road" in draft.lower()
    assert "311.dc.gov" not in call("requestDraft", dict(asked, city="tucson"))
    assert "owner" in call("requestDraft", dict(asked, authority="private")).lower()
    fails("requestDraft", dict(asked, label=""))
