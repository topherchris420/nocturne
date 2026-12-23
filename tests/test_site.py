"""The hosted site leads to a tool that works there, and every local link on it resolves."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
OWNER_PAGE = "https://github.com/topherchris420/nocturne/blob/main/docs/FOR_BUILDING_OWNERS.md"


def page(path):
    return (ROOT / path).read_text(encoding="utf-8")


def links(html):
    return re.findall(r'(?:href|src)="([^"]+)"', html)


@pytest.mark.parametrize("path", ["index.html", "tonight/index.html"])
def test_every_local_link_exists(path):
    local = [x for x in links(page(path)) if not re.match(r"(?:https?:|data:|#)", x)]
    assert local
    for link in local:
        assert ((ROOT / path).parent / link.split("#")[0]).is_file(), link


def test_the_homepage_starts_the_tool_before_anything_else():
    html = page("index.html")
    hero = html[html.index('id="hero-content"'):html.index('class="city"')]
    assert links(hero)[0] == "tonight/index.html"
    assert OWNER_PAGE in links(html)


@pytest.mark.parametrize("path", ["vdl7/planner.html", "vdl7/tonight.html"])
def test_pages_that_need_the_installed_version_point_to_the_one_that_does_not(path):
    assert "../tonight/index.html" in page(path)


def test_the_short_address_reaches_the_page_s_own_folder():
    # Served at /tonight without a slash, engine.js and app.js would be looked up at the site's root.
    redirects = json.loads(page("vercel.json"))["redirects"]
    assert {"source": "/tonight", "destination": "/tonight/index.html", "permanent": False} in redirects


def test_the_page_can_not_send_what_a_building_enters():
    html = page("tonight/index.html")
    policy = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html).group(1)
    assert "default-src 'none'" in policy and "connect-src" not in policy and "http" not in policy
    scripts = page("tonight/app.js") + page("tonight/engine.js")
    assert not re.search(r"\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|innerHTML|insertAdjacentHTML", scripts)


def test_the_page_says_so_when_its_scripts_do_not_arrive():
    # app.js replaces what is inside <main>. Until it does, that must not be an empty screen.
    main = re.search(r'<main id="app">(.*?)</main>', page("tonight/index.html"), re.S).group(1)
    waiting = re.sub(r"<noscript>.*?</noscript>", "", main, flags=re.S)
    assert "<h1>" in waiting
    assert links(waiting) == ["index.html"]                   # a way to try again that needs no script
