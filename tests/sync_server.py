"""The computer's side of a sync, for SyncTest.java on the emulator.

The emulator reaches this machine at 10.0.2.2. The code is fixed and stays valid.
Never use this outside a test.
"""

import asyncio
import tempfile
import time
from pathlib import Path

import storage
from sync import PhoneSync

CODE = "TESTC0DE1234"
START = 1782000000000


async def main():
    base = Path(tempfile.mkdtemp())
    storage.DB = base / "rides.sqlite3"
    ride = {
        "samples": [[START + s * 1000, 200, 140, 90, 30.5] for s in range(3600)],
        "workout": None,
        "log": {
            "id": "from-the-computer",
            "name": "From the computer",
            "dateLabel": "2026-06-21",
            "start": START,
            "seconds": 3600,
        },
    }
    storage.record({"action": "finish", "id": "from-the-computer", "data": ride})
    phones = PhoneSync(base)
    await phones.command({"action": "on"})
    print("Listening", phones.fingerprint, flush=True)
    seen = None
    while True:
        phones.code, phones.until, phones.tries = CODE, time.monotonic() + 60, 0
        now = len(phones.phones), storage.record({"action": "ids"})
        if now != seen:
            print("Phones and rides", *now, flush=True)
            seen = now
        await asyncio.sleep(0.5)


asyncio.run(main())
