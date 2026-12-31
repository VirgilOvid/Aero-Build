"""Spin down of a trainer and zero offset of a power meter, over Bluetooth or ANT+.

One runs at a time, and never during a ride. `state` is what the screen shows. Its steps
are start, faster, coast, done and failed.
"""

import asyncio
import struct
import time
from contextlib import suppress

from bleak.uuids import normalize_uuid_16

from ant import AntLink
from diagnostics import report
from sensors import METER_ROLES

TRAINER_CONTROL = normalize_uuid_16(0x2AD9)
TRAINER_STATUS = normalize_uuid_16(0x2ADA)
METER_POINT = normalize_uuid_16(0x2A66)
SPIN_DOWN = 0x13
ZERO_OFFSET = 0x0C
# Of ANT+ page 1
ANT_SPIN_DOWN = 0x80
ANT_ZERO_OFFSET = 0xAA

SPIN_SECONDS = 300
ZERO_SECONDS = 30
ANSWER_SECONDS = 15
NOT_OFFERED = "Not available here. Use the maker's app. Some devices never need it."
NO_ANSWER = "No answer. Try again."
SPIN_FAILED = "It didn't work. Don't pedal while it slows down."
ZERO_FAILED = "It didn't work. Keep the crank still."


def words(data, i, *, signed=False):
    """A number of two bytes, or None if the device leaves it out."""
    if len(data) < i + 2 or data[i : i + 2] == b"\xff\xff":
        return None
    return int.from_bytes(data[i : i + 2], "little", signed=signed)


class Calibration:
    def __init__(self, trainer):
        self.trainer = trainer
        self.task = None
        self.state = None

    @property
    def active(self):
        return self.task is not None and not self.task.done()

    async def start(self, kind):
        t = self.trainer
        if kind not in ("trainer", *METER_ROLES):
            raise ValueError("Choose a trainer or power meter")
        await self.stop()
        if not t.owner:
            # Aero may be looking for another sensor that is asleep.
            await t.foreground()
        if t.owner or t.lock.locked() or t.setup_lock.locked():
            raise ValueError("Wait for pause or connection to finish")
        client = t.clients.get(kind)
        if client is None or not client.is_connected:
            raise ValueError("Wake it first: turn the pedals")
        if t.live_scan:
            t.live_scan.cancel()
        self.state = {"kind": kind, "step": "start"}
        self.task = asyncio.create_task(self._run(kind, client))

    async def stop(self):
        """Also lets go of a trainer that waits for its spin down."""
        if self.active:
            self.task.cancel()
            with suppress(asyncio.CancelledError):
                await self.task
        self.task = self.state = None

    def _step(self, step, **values):
        self.state = {**self.state, "step": step, **values}

    async def _run(self, kind, client):
        spin = kind == "trainer"
        ant = isinstance(client, AntLink)
        run = (
            (self._spin_ant if ant else self._spin_ble)
            if spin
            else (self._zero_ant if ant else self._zero_ble)
        )
        inbox = asyncio.Queue()

        async def heard():
            """The next message, or None after a quarter of a second."""
            if self.trainer.clients.get(kind) is not client or not client.is_connected:
                raise ValueError("Signal lost. Try again.")
            try:
                return await asyncio.wait_for(inbox.get(), 0.25)
            except TimeoutError:
                return None

        report("calibration", role=kind, status="start")
        try:
            async with asyncio.timeout(SPIN_SECONDS if spin else ZERO_SECONDS):
                self._step("done", **await run(kind, client, inbox, heard))
        except asyncio.CancelledError:
            report("calibration", role=kind, status="stopped")
            raise
        except TimeoutError:
            self._step("failed", error=NO_ANSWER)
        except ValueError as error:
            self._step("failed", error=str(error))
        except Exception as error:  # noqa: BLE001 - Bluetooth errors vary by system
            report("calibration", role=kind, reason=type(error).__name__)
            self._step("failed", error=SPIN_FAILED if spin else ZERO_FAILED)
        finally:
            if ant:
                client.pages = None
        report("calibration", role=kind, status=self.state["step"])

    async def _spin_ble(self, kind, client, inbox, heard):
        t = self.trainer
        find = client.services.get_characteristic
        if not find(TRAINER_STATUS) or not find(TRAINER_CONTROL):
            raise ValueError(NOT_OFFERED)
        await t.notify(
            kind, client, TRAINER_STATUS, lambda _, data: inbox.put_nowait(bytes(data))
        )
        held = waiting = False
        try:
            try:
                await t.command(0)
            except ValueError as error:
                raise ValueError("Another app controls the trainer.") from error
            held = True
            try:
                speeds = await t.command(SPIN_DOWN, b"\x01")
            except ValueError as error:
                raise ValueError(NOT_OFFERED) from error
            waiting = True
            # The trainer slows down from the higher to the lower speed.
            target = max(words(speeds, 0) or 0, words(speeds, 2) or 0) / 100
            self._step("faster", target=target or None)
            while True:
                data = await heard()
                speed, at = t.samples.get("kph", (0, 0))
                if data and len(data) > 1 and data[0] == 0x14:
                    if data[1] == 4:
                        self._step("coast")
                    if data[1] in (2, 3):
                        waiting = False
                        if data[1] == 3:
                            raise ValueError(SPIN_FAILED)
                        return {}
                elif data and data[0] == 0xFF:
                    held = waiting = False
                    raise ValueError("Another app took over the trainer.")
                # Not every trainer says when to stop. Leave those that do some room.
                if target and speed > target + 1 and time.monotonic() - at < 3:
                    self._step("coast")
        finally:
            with suppress(Exception):
                if waiting:
                    await t.command(SPIN_DOWN, b"\x02")
            with suppress(Exception):
                if held:
                    await t.command(8, b"\x01")
            with suppress(Exception):
                await client.stop_notify(TRAINER_STATUS)

    async def _zero_ble(self, kind, client, inbox, heard):
        if not client.services.get_characteristic(METER_POINT):
            raise ValueError(NOT_OFFERED)
        await self.trainer.notify(
            kind, client, METER_POINT, lambda _, data: inbox.put_nowait(bytes(data))
        )
        try:
            await client.write_gatt_char(
                METER_POINT, bytes([ZERO_OFFSET]), response=True
            )
            while True:
                data = await heard()
                if not data or len(data) < 3 or data[:2] != bytes([0x20, ZERO_OFFSET]):
                    continue
                if data[2] == 1:
                    return {"offset": words(data, 3, signed=True)}
                raise ValueError(NOT_OFFERED if data[2] in (2, 3) else ZERO_FAILED)
        finally:
            with suppress(Exception):
                await client.stop_notify(METER_POINT)

    async def _ask(self, client, inbox, request):
        loop = asyncio.get_running_loop()
        # The receiver has a thread of its own.
        client.pages = lambda page: loop.call_soon_threadsafe(inbox.put_nowait, page)
        await client.calibrate(request)

    async def _spin_ant(self, kind, client, inbox, heard):
        since = time.monotonic()
        waiting = True
        try:
            await self._ask(client, inbox, ANT_SPIN_DOWN)
            while True:
                page = await heard()
                started = self.state["step"] != "start"
                if not page:
                    if not started and time.monotonic() - since > ANSWER_SECONDS:
                        raise ValueError(NO_ANSWER)
                elif page[0] == 2 and page[1] & ANT_SPIN_DOWN:
                    speed = words(page, 4)
                    target = speed and round(speed * 0.0036, 1)
                    # Once fast enough, slowing down is what the trainer waits for.
                    fast = page[2] & 0x80 or self.state["step"] == "coast"
                    self._step("coast" if fast else "faster", target=target)
                elif page[0] == 1:
                    waiting = False
                    if not page[1] & ANT_SPIN_DOWN:
                        raise ValueError(SPIN_FAILED if started else NOT_OFFERED)
                    took = words(page, 6)
                    return {"seconds": took and round(took / 1000, 1)}
        finally:
            with suppress(Exception):
                if waiting:
                    await client.calibrate(0)

    async def _zero_ant(self, kind, client, inbox, heard):
        await self._ask(client, inbox, ANT_ZERO_OFFSET)
        while True:
            page = await heard()
            if page and page[0] == 1 and page[1] == 0xAC:
                return {"offset": words(page, 6, signed=True)}
            if page and page[0] == 1 and page[1] == 0xAF:
                raise ValueError(ZERO_FAILED)
