"""Reads workout files: ZWO, ERG and MRC."""

import itertools
import math
import re
import threading
from pathlib import PurePosixPath
from xml.etree import ElementTree as ET


def number(value, low=-1e9, high=1e9):
    return type(value) in (int, float) and math.isfinite(value) and low <= value <= high


def text(value, longest=1000):
    return isinstance(value, str) and len(value) <= longest


def good_workout(row):
    """A row of the library, for the screens and the other devices. shared/checks.ts checks the same."""
    if not isinstance(row, dict) or row.get("source") != "Local":
        return False
    if not re.fullmatch(r"Local:[0-9a-f]{32}", str(row.get("id"))):
        return False
    if not text(row.get("name")) or not text(row.get("description"), 5000):
        return False
    blocks = row.get("blocks")
    if not isinstance(blocks, list) or not 1 <= len(blocks) <= 1500:
        return False
    return all(
        isinstance(b, list)
        and len(b) == 4
        and text(b[0])
        and type(b[1]) is int
        and 1 <= b[1] <= 43200
        and number(b[2], 0.01, 400)
        and (b[3] is None or text(b[3]))
        for b in blocks
    )


def parse_zwo(data, key, source="Domestique"):
    if b"<!" in data.upper().replace(b"<!--", b""):
        raise ValueError("Unsupported declaration")
    root = ET.fromstring(data)
    if root.findtext("sportType", "bike").lower() != "bike":
        raise ValueError("Not cycling")
    blocks = []
    total = 0

    def add(name, seconds, power, cadence):
        nonlocal total
        seconds = round(float(seconds))
        pct = round(float(power) * 100, 2)
        total += seconds
        if (
            not 0 <= seconds <= 43200
            or not 0 < pct <= 400
            or total > 43200
            or len(blocks) >= 1500
        ):
            raise ValueError("Outside supported range")
        if seconds:
            blocks.append([name, seconds, pct, cadence])

    for step in root.find("workout"):
        a = step.attrib
        rpm = a.get("Cadence")
        if step.tag == "IntervalsT":
            count = int(a["Repeat"])
            if not 1 <= count <= 500:
                raise ValueError("Invalid repeat")
            for i in range(count):
                add(f"Effort {i + 1}", a["OnDuration"], a["OnPower"], rpm)
                if float(a["OffDuration"]):
                    add(
                        "Recovery",
                        a["OffDuration"],
                        a["OffPower"],
                        a.get("CadenceResting"),
                    )
        elif step.tag == "SteadyState" and "Power" in a:
            add("Steady", a["Duration"], a["Power"], rpm)
        elif step.tag in ("Warmup", "Cooldown", "Ramp", "SteadyState"):
            # Midpoint staircase, with boundaries rounded only once.
            seconds = round(float(a["Duration"]))
            start, end = float(a["PowerLow"]), float(a["PowerHigh"])
            n = min(60, max(1, (seconds + 14) // 15))
            for i in range(n):
                add(
                    step.tag,
                    round((i + 1) * seconds / n) - round(i * seconds / n),
                    start + (end - start) * (i + 0.5) / n,
                    rpm,
                )
        else:
            # FreeRide has no ERG target. Never invent one.
            raise ValueError(step.tag)
    if not blocks:
        raise ValueError("No blocks")
    return {
        "id": f"{source}:{key}",
        "source": source,
        "name": (root.findtext("name") or key)[:160],
        "description": (root.findtext("description") or "")[:1000],
        "blocks": blocks,
    }


def parse_course(text, name, ftp):
    """Read ERG watts and MRC percent-of-FTP time points, allowing step boundaries."""
    seconds = []
    label = PurePosixPath(name).stem
    description = ""
    collecting = False
    absolute = name.lower().endswith(".erg")
    finished = False
    if not 50 <= ftp <= 600:
        raise ValueError("Profile FTP outside the supported range")
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith((";", "#")):
            continue
        upper = line.upper()
        if upper == "[COURSE DATA]":
            collecting = True
        elif upper == "[END COURSE DATA]":
            finished = True
            break
        elif not collecting:
            if upper.startswith("DESCRIPTION") and "=" in line:
                description = line.split("=", 1)[1].strip()
            if upper.startswith("MINUTES") and ("WATTS" in upper) != absolute:
                raise ValueError("Unexpected power unit")
        else:
            fields = line.split()
            if len(fields) != 2 or len(seconds) > 5000:
                raise ValueError("Invalid course point")
            time = round(float(fields[0]) * 60)
            pct = float(fields[1]) * (100 / ftp if absolute else 1)
            if (
                not 0 <= time <= 43200
                or not 0 < pct <= 400
                or (seconds and time < seconds[-1][0])
            ):
                raise ValueError("Invalid time or intensity")
            seconds.append((time, pct))
    if not finished or not seconds or seconds[0][0] != 0 or not seconds[-1][0]:
        raise ValueError("Missing course data")
    blocks = []
    for (start, power), (end, other) in itertools.pairwise(seconds):
        duration = end - start
        if not duration:
            continue
        steps = 1 if power == other else min(60, (duration + 14) // 15)
        for i in range(steps):
            d = round(duration * (i + 1) / steps) - round(duration * i / steps)
            pct = round(power + (other - power) * (i + 0.5) / steps, 2)
            if pct <= 0 or len(blocks) >= 1500:
                raise ValueError("Unsupported course size")
            blocks.append(["Steady" if power == other else "Ramp", d, pct, None])
    if absolute:
        description = f"Converted from watts at {ftp} W FTP. " + description
    return {
        "name": label[:160],
        "description": description[:1000],
        "source": "Local",
        "blocks": blocks,
    }


# A phone can change the imported workouts too (sync.py).
LIBRARY = threading.Lock()


def local_files(body):
    with LIBRARY:
        return change_files(body)


def change_files(body):
    import hashlib

    from storage import record

    source = "Local"
    rows = record({"id": "custom", "action": "get"}) or {}
    files = body.get("files", [])
    if len(files) > 50:
        raise ValueError("50 files at most")
    skipped = []
    added = 0
    for item in files:
        name = PurePosixPath(item["name"]).name
        content = item["text"].lstrip("\ufeff")
        buf = content.encode("utf8")
        ext = PurePosixPath(name).suffix.lower()
        try:
            if len(buf) > 500000:
                raise ValueError("File too large")
            key = hashlib.sha256(ext.encode() + buf).hexdigest()[:32]
            if ext == ".zwo":
                row = parse_zwo(buf, name, source)
            elif ext in (".erg", ".mrc"):
                row = parse_course(content, name, body["ftp"])
            else:
                raise ValueError("Unsupported extension")
            row["id"] = source + ":" + key
            if row["id"] not in rows:
                added += 1
            rows[row["id"]] = row
        except (ValueError, OverflowError, TypeError, KeyError, ET.ParseError):
            skipped.append(name[:80])
    # A workout that was made here (custom.mjs). An older version of it can go at once.
    saved = body.get("save")
    if saved:
        if not good_workout(saved) or sum(block[1] for block in saved["blocks"]) > 43200:
            raise ValueError("This workout can’t be saved")
        rows[saved["id"]] = {key: saved[key] for key in ("id", "source", "name", "description", "blocks")}
    remove = body.get("remove") or []
    for key in [remove] if isinstance(remove, str) else remove:
        rows.pop(key, None)
    if files or saved or remove:
        record({"id": "custom", "action": "put", "data": rows})
    return {"rows": list(rows.values()), "added": added, "skipped": skipped}
