"""Optional wall-clock ride and setup check. No USB, BLE, account or file access.

Run from the project root with PYTHONPATH=. python tests/soak.py.
The normal test suite covers the same limits with a controlled clock.
"""

import asyncio
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock

from ant import AntLink, fec
from trainer import SETUP_WINDOW, Trainer


def fixture():
    trainer = Trainer()
    radio = trainer.radio
    radio.present = True
    radio.node = object()
    address = "ant:17:1"
    trainer.wanted["trainer"] = address
    link = AntLink(radio, "trainer", address)
    trainer.clients["trainer"] = radio.links["trainer"] = link
    link._transfer = AsyncMock()
    link.probed = True
    return trainer, link


def tick(trainer, link, power):
    link.last = time.monotonic()
    trainer.store("trainer", {"watts": power, "rpm": 80})


async def setup():
    t, link = fixture()
    t.wanted["belt"] = "ant:120:2"
    belt = SimpleNamespace(is_connected=False, disconnect=AsyncMock())
    t.clients["belt"] = t.radio.links["belt"] = belt
    start = time.monotonic()
    while True:
        age = time.monotonic() - start
        if age >= SETUP_WINDOW - 8:
            tick(t, link, 0)
        await t.maintain_links()
        assert "trainer" in t.wanted
        if age < SETUP_WINDOW:
            assert "belt" in t.wanted
        if age > SETUP_WINDOW + 1:
            break
        await asyncio.sleep(1)
    # It is still remembered, but its channel is free.
    assert "belt" in t.wanted and "belt" not in t.clients
    belt.disconnect.assert_awaited_once()
    assert not t.status()["waiting"]
    link._transfer.assert_not_awaited()
    await t.control("setup", 90, start=True)
    await t.control("setup", None)
    assert link._transfer.await_count == 2
    print(
        "Setup passed. Wake before 20 min, expiry after 20 min and explicit Play.",
        flush=True,
    )


async def ride():
    t, link = fixture()
    watchdog = asyncio.create_task(t.watchdog())
    try:
        start = time.monotonic()
        for second in range(SETUP_WINDOW):
            await asyncio.sleep(max(0, start + second - time.monotonic()))
            watts = 120 if (second // 60) % 2 else 95
            tick(t, link, watts)
            await t.control("ride", watts, start=second in (0, 600))
            state = t.status()
            assert state["owner"] and state["watts"] == state["target"] == watts
            if second == 599:
                await t.control("ride", None)
                assert not t.owner and bytes(link._transfer.await_args.args[0]) == fec(
                    "resistance", 0
                )
            if (second + 1) % 300 == 0:
                print(second + 1, "heartbeats checked", flush=True)
        # Keep sending heartbeats but withhold power packets.
        for _ in range(6):
            await asyncio.sleep(1)
            try:
                await t.control("ride", watts)
            except ValueError as error:
                assert "No signal" in str(error)
                break
        else:
            raise AssertionError("Lost power did not stop the workout")
        assert not t.owner and bytes(link._transfer.await_args.args[0]) == fec(
            "resistance", 0
        )
        count = link._transfer.await_count
        tick(t, link, 95)
        try:
            await t.control("ride", 95)
        except ValueError as error:
            assert "Press Play" in str(error)
        assert link._transfer.await_count == count
        print(
            "Ride passed. Pause, restart, power loss, release and no automatic restart.",
            flush=True,
        )
    finally:
        watchdog.cancel()
        await asyncio.gather(watchdog, return_exceptions=True)


async def main():
    await asyncio.gather(setup(), ride())


if __name__ == "__main__":
    asyncio.run(main())
