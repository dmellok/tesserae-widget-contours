"""Smoke tests for contours: fetch() is the clock, the client is a still
that only moves when the host says the page is live."""

from __future__ import annotations

import importlib.util
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).parent.parent

spec = importlib.util.spec_from_file_location("contours_server", ROOT / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)

CLIENT = (ROOT / "client.js").read_text()
MANIFEST = json.loads((ROOT / "plugin.json").read_text())


def _option(name):
    return next(o for o in MANIFEST["cell_options"] if o["name"] == name)


def test_fetch_default():
    out = server.fetch({}, {}, ctx={})
    assert isinstance(out["now_min"], int)
    assert out["now_min"] > 0
    assert set(out) == {"now_min"}


def test_fetch_ignores_unknown_options():
    out = server.fetch({"palette": "nope", "density": None, "seed": 7}, {}, ctx={})
    assert isinstance(out["now_min"], int)


def test_sample_matches_fetch_shape():
    sample = MANIFEST["data_schema"]["sample"]
    assert set(sample) == set(server.fetch({}, {}, ctx={}))
    assert {f["name"] for f in MANIFEST["data_schema"]["fields"]} == set(sample)


def test_manifest_basics():
    assert MANIFEST["version"] == "0.1.0"
    assert MANIFEST["kind"] == "widget"
    names = [o["name"] for o in MANIFEST["cell_options"]]
    assert {"palette", "density", "style", "motion", "seed", "labels", "river", "gradients"} <= set(names)
    for o in MANIFEST["cell_options"]:
        if o["type"] == "select":
            assert o["default"] in {c["value"] for c in o["choices"]}


def test_manifest_palettes_exist_in_client():
    """Every palette offered in the editor is one the client can draw."""
    table = CLIENT.split("const PALETTES = {", 1)[1].split("\n  };", 1)[0]
    drawn = set(re.findall(r"^    (\w+): \{$", table, flags=re.M))
    offered = {c["value"] for c in _option("palette")["choices"]}
    assert offered == drawn
    assert {"survey", "ocean", "forest", "dusk", "blueprint", "night", "ink", "gray", "bwry"} <= offered
    assert _option("palette")["default"] == "survey"


def _table(name):
    body = CLIENT.split(f"const {name} = {{", 1)[1].split("};", 1)[0]
    return set(re.findall(r"(\w+):", body))


def test_manifest_choices_exist_in_client():
    for option, table in (
        ("style", "STYLES"),
        ("density", "DENSITIES"),
        ("density", "INTERVALS"),
        ("motion", "SPEEDS"),
    ):
        assert {c["value"] for c in _option(option)["choices"]} == _table(table)


def test_boolean_options_are_read_by_the_client():
    for o in MANIFEST["cell_options"]:
        if o["type"] == "boolean":
            assert f'o.{o["name"]} !== false' in CLIENT


def test_client_keeps_a_still_and_a_live_path():
    """The client draws a still by default and only moves when the host says
    the page is live; both come from the same draw(scene, time) function."""
    assert "ctx.live === true" in CLIENT and "prefers-reduced-motion" in CLIENT
    assert "__TESSERAE_LIVE" in CLIENT
    assert "if (!live) return;" in CLIENT
    assert "if (!host.isConnected) return;" in CLIENT
    assert CLIENT.count("draw(scene, mapTime())") == 1  # one path for both


def test_land_periods_fold_seamlessly():
    """Map time is folded into ten days and scaled by the pace; every period
    the land moves to must divide the fold at every pace, or the sheet would
    jump once every ten days."""
    periods = [int(p) for p in CLIENT.split("const PERIODS = [", 1)[1].split("]", 1)[0].split(",")]
    literal = [int(p) for p in re.findall(r"\(TAU \* T\) / (\d+)", CLIENT)]
    assert periods and literal
    for pace in (0.4, 1, 2.2):
        fold = round(14400 * pace)
        for p in periods + literal:
            assert fold % p == 0, (pace, p)


def test_client_moves_only_by_frame_callbacks():
    lowered = CLIENT.lower().replace("requestanimationframe", "raf")
    for banned in ("@keyframes", "transition", "animation", "@media", "fetch(", "xmlhttprequest"):
        assert banned not in lowered
    assert "@font-face" not in lowered and "@import" not in lowered
    assert "shadow.innerHTML" in CLIENT and "appendChild" not in CLIENT
