"""Local-only desktop companion. Run from the built project directory."""

import asyncio
import base64
import os
import re
import secrets
import sys
import threading
import time
from contextlib import suppress
from datetime import date
from math import ceil
from pathlib import Path

from aiohttp import ClientError, ClientSession, ClientTimeout, FormData, web

from partners import partner
from account import Account
from ant import TransferError
from catalog import local_files
from coaching import coach
from coros import command as coros
from diagnostics import elapsed, report
from icu_login import authorization, command as icu_login
from storage import BASE, fit_bytes, fit_dir, fit_filename, record, rider_dir, save_fit_file, use_rider
from sync import PhoneSync
from trainer import Trainer

ROOT = Path(__file__).resolve().parent / "dist"
SECRET = os.environ.pop("AERO_SECRET", "")
PORT = int(os.environ.get("AERO_PORT", "18732"))
HOST = f"127.0.0.1:{PORT}"
URL = "http://" + HOST
ICU = "https://intervals.icu/api/v1/athlete/0"
# The workouts that Aero puts in the calendar there
EVENT_ID = re.compile(r"aero-\d{4}-\d\d-\d\d\.[a-z]{1,10}-[\w-]{1,20}\Z", re.ASCII)
# What Aero reads of an activity.
ICU_FIELDS = (
    "id,start_date_local,start_date,name,type,source,trainer,moving_time,distance,icu_distance,"
    "icu_training_load,icu_rpe,icu_intensity,calories,stream_types"
)
# The seconds of a ride: what to ask for
STREAMS = ("time", "watts", "heartrate", "cadence", "velocity_smooth")
trainer = Trainer()
phones = PhoneSync(riding=lambda: trainer.owner is not None)
account = Account()
rider = ""
# What reads or writes the rider's files, and how many of those run.
FILES = {"account", "fit", "import-files", "record", "sync"}
using = 0


async def ride_as(body):
    """The rider's rides, account, phones and heart rate belt. The trainer stays connected."""
    global rider, phones, account
    new, name = body.get("id"), body.get("name")
    base = rider_dir(new)
    if new == rider:
        return use_rider(rider, name)
    if trainer.owner is not None or trainer.lock.locked():
        raise ValueError("Finish the ride first")
    await phones.stop()
    await account.stop()
    try:
        # What still runs for the last rider must not write into the files of the next.
        for _ in range(200):
            if not using:
                break
            await asyncio.sleep(0.05)
        else:
            raise ValueError("Aero is still saving. Try again.")
        await trainer.belong(base / "sensors.json" if new else None)
        use_rider(new, name)
        rider = new
    finally:
        phones = PhoneSync(rider_dir(rider), riding=lambda: trainer.owner is not None)
        account = Account(rider_dir(rider))
        await phones.resume()


def state():
    return {**trainer.status(), "fitDir": str(fit_dir()), "synced": phones.changes}


@web.middleware
async def local_only(req, handler):
    if SECRET and not secrets.compare_digest(
        req.headers.get("X-Aero-Session", ""), SECRET
    ):
        raise web.HTTPForbidden()
    if req.host != HOST or req.headers.get("Origin", URL) != URL:
        raise web.HTTPForbidden()
    if req.path.startswith("/api/") and req.headers.get("X-Aero") != "1":
        raise web.HTTPForbidden()
    response = await handler(req)
    response.headers.update(
        {
            "Content-Security-Policy": "default-src 'self'; img-src 'self' https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        }
    )
    return response


async def index(req):
    return web.FileResponse(ROOT / "index.html")


pauses = {}  # Until when Intervals.icu wants no requests of a rider


def check_pause(headers):
    """Intervals.icu can ask for a pause. Whoever goes on asking is blocked for longer."""
    left = pauses.get(headers["Authorization"], 0) - time.monotonic()
    if left > 0:
        raise ValueError(f"Intervals.icu asks for a pause. Again in {ceil(left / 60)} min.")


def note_answer(headers, response):
    """A pause that it asks for, and a login that it doesn't take any more."""
    if response.status == 429:
        wait = response.headers.get("Retry-After", "")
        seconds = int(wait) if re.fullmatch(r"\d{1,6}", wait, re.ASCII) else 15 * 60
        pauses[headers["Authorization"]] = time.monotonic() + min(seconds, 6 * 3600)
        check_pause(headers)
    if response.status in (401, 403):
        signed = headers["Authorization"].startswith("Bearer ")
        raise ValueError(
            f"Intervals.icu ended the connection (HTTP {response.status}). Connect it again."
            if signed
            else f"Intervals.icu refused the API key (HTTP {response.status}). Check the key and try again."
        )


async def fetch(session, method, url, *, headers, **kw):
    check_pause(headers)
    async with session.request(method, url, headers=headers, allow_redirects=False, **kw) as response:
        note_answer(headers, response)
        if not 200 <= response.status < 300:
            raise ValueError(
                f"Provider returned HTTP {response.status}. Check access and try again."
            )
        return await response.json(content_type=None)


async def send_plan(session, headers, body):
    """Make the workouts of Aero in the calendar those of the plan.

    The id of a workout says what is in it (icuPlan.mjs), so what is there with the same id
    stays. Everything that isn't from Aero stays too, and so does what starts like `keep`.
    """
    first = date.fromisoformat(body["day"])
    plan = [calendar_event(workout) for workout in body["events"]]
    wanted = {event["external_id"] for event in plan}
    keep = tuple(str(start) for start in body["keep"])
    url = ICU + "/events"
    params = {
        "oldest": str(first),
        "newest": str(date.fromisoformat(body["until"])),
        "category": "WORKOUT",
    }
    there = await fetch(session, "GET", url, headers=headers, params=params)
    if not isinstance(there, list):
        raise ValueError("Unexpected answer from Intervals.icu")
    seen, old = set(), []
    for row in there:
        name = row.get("external_id")
        if not isinstance(name, str) or not EVENT_ID.match(name):
            continue
        if name in seen or not (name in wanted or name.startswith(keep)):
            old.append({"id": row["id"]})
        seen.add(name)
    new = [event for event in plan if event["external_id"] not in seen]
    # The new ones first: should the connection end, nothing is missing there.
    for at in range(0, len(new), 50):
        await fetch(
            session,
            "POST",
            url + "/bulk",
            headers=headers,
            params={"upsert": "true", "upsertOnUid": "false", "updatePlanApplied": "false"},
            json=new[at : at + 50],
        )
    for at in range(0, len(old), 50):
        await fetch(session, "PUT", url + "/bulk-delete", headers=headers, json=old[at : at + 50])
    return {"added": len(new), "removed": len(old)}


def calendar_event(workout):
    if not EVENT_ID.match(workout["id"]) or workout["type"] not in ("Ride", "Run", "Swim"):
        raise ValueError("Unknown workout")
    return {
        "category": "WORKOUT",
        "external_id": workout["id"],
        "start_date_local": f"{date.fromisoformat(workout['day'])}T00:00:00",
        "type": workout["type"],
        "name": str(workout["name"])[:200],
        "description": str(workout["text"])[:20000],
        "moving_time": int(workout["sec"]),
        "target": str(workout["target"]),
    }


def athlete_profile(data):
    """Return only fields used by Aero, in the profile form's units and ranges."""
    if not isinstance(data, dict):
        raise ValueError("Invalid athlete profile")  # noqa: TRY004 - invalid provider response
    profile = {}
    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        name = " ".join(
            part.strip()
            for part in (data.get("firstname"), data.get("lastname"))
            if isinstance(part, str) and part.strip()
        )
    if name:
        profile["name"] = name.strip()[:40]

    def add(field, value, low, high):
        if field in profile:
            return
        if type(value) not in (int, float) or not low <= value <= high:
            return
        if field == "weightKg":
            profile[field] = value
        elif int(value) == value:
            profile[field] = int(value)

    add("weightKg", data.get("icu_weight"), 20, 300)
    add("weightKg", data.get("weight"), 20, 300)
    add("restingHr", data.get("icu_resting_hr"), 25, 160)
    # Virtual rides can have their own settings, or share the Ride profile.
    sports = data.get("sportSettings")
    if isinstance(sports, list):
        for kind in ("VirtualRide", "Ride", "GravelRide", "MountainBikeRide"):
            for sport in sports:
                if not isinstance(sport, dict):
                    continue
                types = sport.get("types")
                if not isinstance(types, list) or kind not in types:
                    continue
                add("ftp", sport.get("indoor_ftp"), 50, 600)
                add("ftp", sport.get("ftp"), 50, 600)
                add("maxHr", sport.get("max_hr"), 90, 240)
                add("lthr", sport.get("lthr"), 60, 230)
                model = sport.get("mmp_model")
                if isinstance(model, dict):
                    add("eFtp", model.get("ftp"), 50, 600)
                    add("wPrime", model.get("wPrime"), 1, 200000)
    add("ftp", data.get("icu_ftp"), 50, 600)
    # Threshold paces come in meters a second. Aero has seconds a km, and for 100 m.
    for field, kind, meters, low, high in (("runPace", "Run", 1000, 120, 900), ("swimPace", "Swim", 100, 40, 400)):
        for sport in sports if isinstance(sports, list) else ():
            types = sport.get("types") if isinstance(sport, dict) else None
            speed = sport.get("threshold_pace") if isinstance(types, list) and kind in types else None
            if type(speed) in (int, float) and speed > 0:
                add(field, int(meters / speed + 0.5), low, high)
    return profile


async def api(req):
    op = req.match_info["op"]
    start = time.monotonic()
    if op not in {
        "scan",
        "control",
        "calibrate",
        "connect",
        "seek",
        "connect-zwift",
        "route",
        "coach",
        "status",
        "fit",
        "record",
        "partner",
        "athlete",
        "wellness",
        "upload",
        "activities",
        "streams",
        "track",
        "calendar",
        "icu-login",
        "coros",
        "import-files",
        "sync",
        "account",
        "rider",
    }:
        raise web.HTTPNotFound()
    global using
    using += op in FILES
    try:
        body = await req.json()
        if op == "partner":
            return web.json_response(await partner(body, rider))
        if op == "icu-login":
            return web.json_response(await icu_login(body))
        if op == "coros":
            return web.json_response(await coros(body))
        if op == "sync":
            return web.json_response(await phones.command(body))
        if op == "account":
            return web.json_response(await account.command(body))
        if op == "import-files":
            return web.json_response(await asyncio.to_thread(local_files, body))
        if op == "record":
            if (
                body.get("action") == "finish"
                and body.get("id") != "pending"
                and isinstance(body.get("data"), dict)
                and body["data"].get("samples")
                and body["data"].get("log")
            ):
                log = body["data"]["log"]
                with suppress(Exception):
                    saved_fit = await asyncio.to_thread(
                        save_fit_file,
                        body["data"]["samples"],
                        log.get("dateLabel"),
                        log.get("name"),
                    )
                    log["fitFile"] = saved_fit["path"]
                    log["fitFilename"] = saved_fit["filename"]
            return web.json_response(await asyncio.to_thread(record, body))
        if op == "fit":
            data = await asyncio.to_thread(record, {"id": body["id"], "action": "get"})
            if not data:
                raise ValueError("Recording not found")
            binary = await asyncio.to_thread(fit_bytes, data["samples"])
            log = data.get("log") or {}
            fname = log.get("fitFilename") or fit_filename(
                log.get("dateLabel"), log.get("name")
            )
            return web.json_response(
                {
                    "fit": base64.b64encode(binary).decode(),
                    "filename": fname,
                    "fitDir": str(fit_dir()),
                    "fitFile": log.get("fitFile"),
                }
            )
        if op == "coach":
            data = await coach(body)
            report(
                "provider",
                provider=body["provider"],
                elapsedMs=elapsed(start),
                status="success",
            )
            return web.json_response(data)
        if op == "scan":
            if "on" not in body:
                return web.json_response(await trainer.scan(body.get("protocol", "ble")))
            await trainer.listen(body["on"] is True)
            return web.json_response(state())
        if op == "connect":
            await trainer.connect(body["kind"], body["address"])
            info = trainer.listing.get(body["address"], {})
            if body["kind"] == "playRight" and info.get("zwiftKind") == "rideRight":
                left_addr = next(
                    (
                        a
                        for a, row in trainer.listing.items()
                        if row.get("zwiftKind") == "rideLeft"
                    ),
                    None,
                )
                if left_addr and trainer.wanted.get("playLeft") != left_addr:
                    with suppress(Exception):
                        await trainer.connect("playLeft", left_addr)
        elif op == "seek":
            trainer.seek()
        elif op == "connect-zwift":
            linked = await trainer.auto_link_zwift()
            return web.json_response({**state(), "linked": linked})
        elif op == "rider":
            await ride_as(body)
        elif op == "calibrate":
            # Without a sensor, it stops what runs.
            if body.get("kind"):
                await trainer.calibration.start(body["kind"])
            else:
                await trainer.calibration.stop()
        elif op == "route":
            # A remembered sensor that connects by itself waits for the rider's choice. An
            # ANT+ stick that is opening can't be stopped, so the choice waits for it.
            if not trainer.owner:
                await trainer.foreground()
                await trainer.set_up()
            trainer.configure(body)
        elif op == "control":
            frame = await trainer.control(
                body["owner"], body["watts"], start=body.get("start") is True, motion=body.get("motion")
            )
            return web.json_response({**state(), "powerFrame": frame})
        elif op in ("athlete", "wellness", "upload", "activities", "streams", "track", "calendar"):
            key = body["key"].strip()
            if not key:
                raise ValueError("Connect Intervals.icu first")
            async with ClientSession(timeout=ClientTimeout(total=30)) as session:
                headers = {"Authorization": authorization(key)}
                if op == "athlete":
                    data = await fetch(session, "GET", ICU, headers=headers)
                    return web.json_response(athlete_profile(data))
                if op == "activities":
                    params = {
                        "oldest": str(date.fromisoformat(body["from"])),
                        "newest": str(date.fromisoformat(body["day"])),
                    }
                    url = ICU + "/activities"
                    recent = None
                    if body.get("brief"):
                        # Years of them are megabytes with all their fields.
                        brief = {**params, "fields": ICU_FIELDS}
                        recent = await fetch(session, "GET", url, headers=headers, params=brief)
                        # Without the days it's not the same as without `fields`.
                        if not isinstance(recent, list) or any("start_date_local" not in row for row in recent):
                            recent = None
                    if recent is None:
                        recent = await fetch(session, "GET", url, headers=headers, params=params)
                    return web.json_response(
                        [
                            {
                                "id": str(row["id"]),
                                "day": row["start_date_local"][:10],
                                "start": row.get("start_date")
                                or row["start_date_local"],
                                "name": row.get("name") or row.get("type"),
                                "tss": row.get("icu_training_load"),
                                "seconds": row.get("moving_time"),
                                "rpe": row.get("icu_rpe"),
                                "intensity": row.get("icu_intensity"),
                                "type": row.get("type"),
                                "trainer": row.get("trainer") is True,
                                "source": row.get("source"),
                                "meters": row.get("distance")
                                or row.get("icu_distance"),
                                "kcal": row.get("calories"),
                                "map": "latlng"
                                in (row.get("stream_types") or ["latlng"]),
                            }
                            for row in recent
                            if row.get("start_date_local")
                        ]
                    )
                if op in ("streams", "track"):
                    ride = str(body["id"])
                    if not re.fullmatch(r"[\w-]{1,40}", ride, re.ASCII):
                        raise ValueError("Unknown ride")
                    ride = f"{ICU.removesuffix('/athlete/0')}/activity/{ride}"
                if op == "track":
                    data = await fetch(session, "GET", ride + "/map", headers=headers)
                    points = data.get("latlngs") if isinstance(data, dict) else None
                    return web.json_response(
                        [
                            point
                            for point in points or []
                            if isinstance(point, list)
                            and len(point) == 2
                            and all(type(v) in (int, float) for v in point)
                        ]
                    )
                if op == "streams":
                    rows = await fetch(
                        session,
                        "GET",
                        ride + "/streams.json",
                        headers=headers,
                        params={"types": ",".join(STREAMS)},
                    )
                    return web.json_response(
                        {
                            row["type"]: row["data"]
                            for row in (rows if isinstance(rows, list) else [])
                            if row.get("type") in STREAMS
                            and isinstance(row.get("data"), list)
                        }
                    )
                if op == "wellness":
                    day = date.fromisoformat(body["day"])
                    data = await fetch(
                        session, "GET", f"{ICU}/wellness/{day}", headers=headers
                    )
                    if not data:
                        raise ValueError("No wellness data for today")
                    today = {
                        k: data.get(k)
                        for k in (
                            "ctl",
                            "atl",
                            "restingHR",
                            "weight",
                            "hrv",
                            "sleepSecs",
                            "rampRate",
                        )
                    }
                    if body.get("from"):
                        # What is normal for this rider. Today counts without it too.
                        params = {
                            "oldest": str(date.fromisoformat(body["from"])),
                            "newest": str(day),
                        }
                        try:
                            past = await fetch(
                                session,
                                "GET",
                                ICU + "/wellness",
                                headers=headers,
                                params=params,
                            )
                        except (ValueError, ClientError, TimeoutError):
                            past = []
                        today["past"] = [
                            {
                                "day": str(row["id"]),
                                "hrv": row.get("hrv"),
                                "restingHR": row.get("restingHR"),
                                "sleepSecs": row.get("sleepSecs"),
                                "ctl": row.get("ctl"),
                                "atl": row.get("atl"),
                                "load": row.get("ctlLoad"),
                            }
                            for row in (past if isinstance(past, list) else [])
                            if row.get("id") and row["id"] != str(day)
                        ]
                    return web.json_response(today)
                if op == "calendar":
                    return web.json_response(await send_plan(session, headers, body))
                form = FormData()
                form.add_field(
                    "file",
                    body["tcx"].encode(),
                    filename="aero.tcx",
                    content_type="application/xml",
                )
                check_pause(headers)
                async with session.post(
                    ICU + "/activities",
                    headers=headers,
                    data=form,
                    allow_redirects=False,
                    params={
                        "name": body["name"],
                        "device_name": "Aero",
                        "description": f"Indoor ride • RPE {body['rpe']}/10",
                    },
                ) as response:
                    note_answer(headers, response)
                    if response.status not in (200, 201):
                        raise ValueError(
                            f"Not uploaded (HTTP {response.status}). The ride stays on this device."
                        )
                    return web.json_response({"duplicate": response.status == 200})
        elif op != "status":
            raise ValueError("Unknown operation")
        return web.json_response(state())
    except TimeoutError:
        report("request", op=op, status="timeout", elapsedMs=elapsed(start))
        return web.json_response(
            {"error": "Timed out. Check the device or network."}, status=504
        )
    except Exception as error:  # noqa: BLE001 - provider errors must not expose credential-bearing URLs
        report(
            "request",
            op=op,
            status="failed",
            reason=type(error).__name__,
            elapsedMs=elapsed(start),
        )
        msg = (
            str(error)
            if type(error) in (ValueError, TransferError)
            else type(error).__name__
        )
        return web.json_response({"error": f"{op.title()} • {msg}"}, status=400)
    finally:
        using -= op in FILES


async def lifecycle(app):
    workers = [trainer.watchdog, trainer.monitor]
    if not os.environ.get("AERO_TEST"):
        workers.extend((trainer.maintenance, trainer.pads.poll))
        trainer.remember(BASE / "sensors.json")
    tasks = [asyncio.create_task(fn()) for fn in workers]
    await phones.resume()
    # The workouts come with Aero now. Older versions kept a download here.
    with suppress(OSError):
        (BASE / "library.json").unlink()
    yield
    await phones.stop()
    await account.stop()
    await trainer.listen(False)
    await trainer.calibration.stop()
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    with suppress(Exception):
        await trainer.stop()
    for client in list(trainer.clients.values()):
        with suppress(Exception):
            await client.disconnect()
    await trainer.radio.shutdown()


def application():
    app = web.Application(middlewares=[local_only], client_max_size=100_000_000)
    app.cleanup_ctx.append(lifecycle)
    app.router.add_get("/", index)
    app.router.add_post("/api/{op}", api)
    app.router.add_static("/assets", ROOT / "assets")
    return app


async def serve():
    if not SECRET:
        raise SystemExit("Start Aero through Electron.")
    runner = web.AppRunner(application(), access_log=None)
    await runner.setup()
    try:
        site = web.TCPSite(runner, "127.0.0.1", PORT)
        await site.start()
        done = asyncio.Event()
        loop = asyncio.get_running_loop()

        def monitor():
            sys.stdin.readline()
            loop.call_soon_threadsafe(done.set)

        threading.Thread(target=monitor, daemon=True).start()
        print("AERO_READY", flush=True)
        await done.wait()
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    if sys.argv[1:2] == ["--plex-window"]:
        from htpc import supervise

        supervise(Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4] if len(sys.argv) > 4 else None)
    else:
        asyncio.run(serve())
