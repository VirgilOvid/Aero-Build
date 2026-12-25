"""Local-first, versioned rider records and FIT file archival."""

import json
import os
import re
import sqlite3
import sys
import time
from contextlib import closing
from pathlib import Path

BASE = Path(os.environ.get("AERO_DATA", Path.home() / ".aero"))
DB = BASE / "rides.sqlite3"
# In the folder for FIT files. The first rider has none.
FITS = ""


def rider_dir(rider):
    """Several people can ride on one computer. The first one's files are where they always
    were. The others have a folder each, by an id from desktop/riders.ts."""
    if not isinstance(rider, str) or not re.fullmatch(r"([0-9a-f]{12})?", rider):
        raise ValueError("Unknown rider")
    return BASE / "riders" / rider if rider else BASE


def use_rider(rider, name=""):
    """From now on, everything here is about this rider."""
    global DB, FITS
    DB = rider_dir(rider) / "rides.sqlite3"
    DB.parent.mkdir(parents=True, exist_ok=True)
    folder = re.sub(r'[<>:"/\\|?*\x00-\x1f\s]+', " ", str(name or ""))[:40].strip(" .")
    if re.fullmatch(r"con|prn|aux|nul|(com|lpt)\d", folder, re.IGNORECASE):
        folder = ""  # Windows has no such folder
    FITS = (folder or "Rider " + rider[:4]) if rider else ""


def fit_dir():
    """Return an easy-to-find folder for exported FIT files (~/Documents/Aero Rides).

    A Mac asks before an app may use Documents, and the end of a ride would wait for
    the answer. The home folder needs none.
    """
    return all_fits() / FITS


def all_fits():
    override = os.environ.get("AERO_FIT_DIR")
    if override:
        return Path(override)
    if os.environ.get("AERO_TEST"):
        return BASE / "rides"
    docs = Path.home() / "Documents"
    use_docs = docs.is_dir() and sys.platform != "darwin"
    return (docs if use_docs else Path.home()) / "Aero Rides"


def fit_filename(date_label, workout_name):
    """Build a clean, filesystem-safe filename like 2026-12-19_Sweet_Spot_3x12.fit."""
    day = re.sub(r"[^0-9-]", "", str(date_label or ""))[:10] or time.strftime("%Y-%m-%d")
    slug = re.sub(r"[^A-Za-z0-9]+", "_", str(workout_name or "Indoor_Ride")).strip("_")
    slug = slug[:64] or "Indoor_Ride"
    return f"{day}_{slug}.fit"


def save_fit_file(samples, date_label, workout_name, directory=None):
    """Write a complete .fit file into ~/Documents/Aero Rides named by date and workout."""
    target_dir = Path(directory) if directory else fit_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    base_name = fit_filename(date_label, workout_name)
    stem = Path(base_name).stem
    dest = target_dir / base_name
    suffix = 2
    while dest.exists():
        dest = target_dir / f"{stem}_{suffix}.fit"
        suffix += 1
    binary = fit_bytes(samples)
    tmp = dest.with_suffix(".fit.tmp")
    tmp.write_bytes(binary)
    tmp.replace(dest)
    return {"path": str(dest), "dir": str(target_dir), "filename": dest.name}


def connect():
    DB.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS records (rider TEXT, id TEXT, updated INTEGER, data TEXT, PRIMARY KEY(rider,id))"
    )
    # Rides that the rider deleted, so that a sync with the phone doesn't bring them back.
    conn.execute("CREATE TABLE IF NOT EXISTS deleted (rider TEXT, id TEXT, PRIMARY KEY(rider,id))")
    # What this computer knows of the rider's account (account.py).
    conn.execute("CREATE TABLE IF NOT EXISTS account (state TEXT)")
    # The list of rides needs the short log of each, not its every second.
    try:
        conn.execute("CREATE INDEX IF NOT EXISTS logs ON records (rider, id, updated, json_extract(data,'$.log'))")
    except sqlite3.Error:
        pass  # Without it, or with a damaged ride, the list only takes longer.
    return conn


def delete_ride(conn, ride_id):
    conn.execute("DELETE FROM records WHERE rider='local' AND id=?", (ride_id,))
    if ride_id not in ("pending", "custom"):
        conn.execute("INSERT OR IGNORE INTO deleted VALUES ('local',?)", (ride_id,))


def account_data():
    """What syncs with the account, but for the settings, which the screens have."""
    with closing(connect()) as conn:
        rides = conn.execute(
            "SELECT id, json_extract(data,'$.log') FROM records WHERE rider='local' AND id NOT IN ('pending','custom') AND json_valid(data)"
        ).fetchall()
        custom = conn.execute(
            "SELECT data FROM records WHERE rider='local' AND id='custom'"
        ).fetchone()
        state = conn.execute("SELECT state FROM account").fetchone()
        return {
            "rides": {ride_id: json.loads(log) for ride_id, log in rides if log},
            "workouts": json.loads(custom[0]) if custom else {},
            "state": json.loads(state[0]) if state else None,
        }


def change_account_data(workouts, rides, state, forget=False):
    """Only what changed, all at once. None removes a workout or a ride."""
    with closing(connect()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        if workouts:
            custom = conn.execute(
                "SELECT data FROM records WHERE rider='local' AND id='custom'"
            ).fetchone()
            rows = {**(json.loads(custom[0]) if custom else {}), **workouts}
            rows = {k: v for k, v in rows.items() if v is not None}
            conn.execute(
                "INSERT OR REPLACE INTO records VALUES ('local','custom',?,?)",
                (time.time_ns(), json.dumps(rows)),
            )
        for ride_id, log in rides.items():
            if log is None:
                delete_ride(conn, ride_id)
                continue
            conn.execute(
                "UPDATE records SET data=json_set(data,'$.log',json(?)) WHERE rider='local' AND id=?",
                (json.dumps(log), ride_id),
            )
        if state or forget:
            conn.execute("DELETE FROM account")
        if state:
            conn.execute("INSERT INTO account VALUES (?)", (json.dumps(state),))


def record(body):
    with closing(connect()) as conn, conn:
        args = ("local", body.get("id", ""))
        action = body["action"]
        if action in ("put", "finish"):
            conn.execute(
                "INSERT OR REPLACE INTO records VALUES (?,?,?,?)",
                (*args, time.time_ns(), json.dumps(body["data"])),
            )
            # A ride from Intervals.icu can count again after it didn't.
            conn.execute("DELETE FROM deleted WHERE rider=? AND id=?", args)
            if (
                action == "finish"
                and body.get("id") != "pending"
                and body["data"].get("log")
            ):
                conn.execute(
                    "DELETE FROM records WHERE rider=? AND id='pending'", (args[0],)
                )
        elif action == "add":
            conn.execute("DELETE FROM deleted WHERE rider=? AND id=?", args)
            return (
                conn.execute(
                    "INSERT OR IGNORE INTO records VALUES (?,?,?,?)",
                    (*args, time.time_ns(), json.dumps(body["data"])),
                ).rowcount
                > 0
            )
        elif action == "ids":
            rows = conn.execute(
                "SELECT id FROM records WHERE rider=? AND id!='pending' AND json_valid(data) AND json_extract(data,'$.log') IS NOT NULL",
                (args[0],),
            )
            return [r[0] for r in rows]
        elif action == "delete":
            delete_ride(conn, args[1])
        elif action == "deleted":
            rows = conn.execute("SELECT id FROM deleted WHERE rider=?", (args[0],))
            return [r[0] for r in rows]
        elif action == "get":
            row = conn.execute(
                "SELECT data FROM records WHERE rider=? AND id=?", args
            ).fetchone()
            return json.loads(row[0]) if row else None
        elif action == "logs":
            rows = conn.execute(
                "SELECT json_extract(data,'$.log') FROM records WHERE rider=? AND id!='pending' AND json_valid(data) ORDER BY updated DESC",
                (args[0],),
            )
            return sorted(
                [json.loads(r[0]) for r in rows if r[0]],
                key=lambda log: log.get("start", 0),
                reverse=True,
            )
        else:
            raise ValueError("Invalid recording operation")
        return True


def fit_bytes(samples):
    from fit_tool.fit_file_builder import FitFileBuilder
    from fit_tool.profile.messages.activity_message import ActivityMessage
    from fit_tool.profile.messages.event_message import EventMessage
    from fit_tool.profile.messages.file_id_message import FileIdMessage
    from fit_tool.profile.messages.lap_message import LapMessage
    from fit_tool.profile.messages.record_message import RecordMessage
    from fit_tool.profile.messages.session_message import SessionMessage
    from fit_tool.profile.profile_type import (
        Event,
        EventType,
        FileType,
        Manufacturer,
        Sport,
        SubSport,
    )

    if not samples:
        raise ValueError("No samples recorded")
    builder = FitFileBuilder()

    def add(cls, **values):
        item = cls()
        for k, v in values.items():
            if v is not None:
                setattr(item, k, v)
        builder.add(item)

    start = samples[0][0] - 1000
    end = samples[-1][0]
    add(
        FileIdMessage,
        type=FileType.ACTIVITY,
        manufacturer=Manufacturer.DEVELOPMENT,
        time_created=start,
        product=1,
    )
    previous = start
    valid_watts = []
    valid_hr = []
    valid_cad = []
    for ms, watts, hr, rpm, *other in samples:
        if ms - previous > 1800:
            add(
                EventMessage,
                timestamp=previous,
                event=Event.TIMER,
                event_type=EventType.STOP_ALL,
            )
        if previous == start or ms - previous > 1800:
            add(
                EventMessage,
                timestamp=ms - 1000,
                event=Event.TIMER,
                event_type=EventType.START,
            )
        cad = round(rpm) if rpm is not None and 0 <= rpm < 255 else None
        if watts is not None and watts >= 0:
            valid_watts.append(round(watts))
        if hr is not None and 0 < hr < 255:
            valid_hr.append(round(hr))
        if cad is not None and cad > 0:
            valid_cad.append(cad)
        add(
            RecordMessage,
            timestamp=ms,
            power=watts,
            heart_rate=hr,
            # FIT reserves 0xff for an invalid cadence.
            cadence=cad,
            speed=other[0] / 3.6
            if other and other[0] is not None and 0 <= other[0] < 230
            else None,
        )
        previous = ms
    add(EventMessage, timestamp=end, event=Event.TIMER, event_type=EventType.STOP_ALL)
    summary = {
        "timestamp": end,
        "start_time": start,
        "total_timer_time": len(samples),
        "total_elapsed_time": (end - start) / 1000,
        "sport": Sport.CYCLING,
        "avg_power": round(sum(valid_watts) / len(valid_watts)) if valid_watts else None,
        "max_power": max(valid_watts) if valid_watts else None,
        "avg_heart_rate": round(sum(valid_hr) / len(valid_hr)) if valid_hr else None,
        "max_heart_rate": max(valid_hr) if valid_hr else None,
        "avg_cadence": round(sum(valid_cad) / len(valid_cad)) if valid_cad else None,
        "max_cadence": max(valid_cad) if valid_cad else None,
    }
    add(LapMessage, **summary)
    add(
        SessionMessage,
        **summary,
        sub_sport=SubSport.INDOOR_CYCLING,
        first_lap_index=0,
        num_laps=1,
    )
    add(ActivityMessage, timestamp=end, total_timer_time=len(samples), num_sessions=1)
    return builder.build().to_bytes()
