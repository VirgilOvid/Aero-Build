"""Emit structured operational events only. Never pass raw user or sensor data."""

import json
import os
import time
from contextlib import suppress

enabled = bool(os.environ.get("AERO_PORT"))


def report(name, **fields):
    if enabled:
        with suppress(BrokenPipeError):
            print(
                "AERO_DIAG " + json.dumps({"event": name, "fields": fields}), flush=True
            )


def elapsed(start):
    return round((time.monotonic() - start) * 1000)


def health(state):
    metrics = ("watts", "rpm", "hr", "kph")
    roles = (
        "trainer",
        "power",
        "belt",
        "cadence",
        "speed",
        "combined",
        "playLeft",
        "playRight",
        "powerB",
        "powerC",
    )
    return dict(
        connected=sum(1 << i for i, r in enumerate(roles) if r in state["devices"]),
        ant=state["ant"],
        active=state["owner"],
        fault=bool(state["errors"] or state["alert"] or state["antError"]),
        **{k: state["sources"].get(k, "none") for k in metrics},
    )
