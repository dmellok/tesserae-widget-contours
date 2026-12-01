"""Contours is a generative, client-side widget: the terrain is drawn
deterministically from a seed, and the land moves as a smooth function of
wall-clock time, so the server only supplies the clock (minutes since the
epoch).
"""

from __future__ import annotations

import time
from typing import Any


def fetch(
    options: dict[str, Any], settings: dict[str, Any], *, ctx: dict[str, Any]
) -> dict[str, Any]:
    try:
        now = time.time()
    except Exception:
        now = 0.0
    return {
        "now_min": int(now // 60),
    }
