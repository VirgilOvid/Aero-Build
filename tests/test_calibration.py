"""Spin down and zero offset, with devices that answer as the profiles describe."""

import asyncio
import struct
import time
import unittest
from unittest.mock import patch

from aero import Trainer
from ant import AntLink, Radio, calibration_page
from calibration import METER_POINT, NOT_OFFERED, SPIN_FAILED, TRAINER_STATUS, ZERO_FAILED
from trainer import CONTROL


class Device:
    """A Bluetooth sensor. `answers` has the reply to each command by its first byte."""

    is_connected = True

    def __init__(self, trainer, chars, answers):
        self.trainer, self.chars, self.answers = trainer, chars, answers
        self.services = self
        self.listeners = {}
        self.frames = []

    address = "device"

    def get_characteristic(self, uuid):
        return uuid if uuid in self.chars else None

    async def start_notify(self, uuid, callback):
        self.listeners[uuid] = callback

    async def stop_notify(self, uuid):
        del self.listeners[uuid]

    async def disconnect(self):
        self.is_connected = False

    async def write_gatt_char(self, uuid, data, response):
        self.frames.append(bytes(data))
        answer = self.answers.get(data[0], b"\x01")
        if answer is None:
            return
        if uuid == CONTROL:
            self.trainer.response(None, bytes([128, data[0]]) + answer)
        else:
            self.say(uuid, bytes([32, data[0]]) + answer)

    def say(self, uuid, data):
        self.listeners[uuid](None, bytearray(data))


SPEEDS = b"\x01" + struct.pack("<HH", 1200, 3600)


class Bluetooth(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.t = Trainer()

    async def asyncTearDown(self):
        await self.t.calibration.stop()

    def connect(self, kind, chars, answers=None):
        self.t.clients[kind] = device = Device(self.t, chars, answers or {})
        return device

    async def until(self, step):
        async with asyncio.timeout(3):
            while self.t.calibration.state["step"] != step:
                await asyncio.sleep(0.01)
        return self.t.status()["calibration"]

    async def test_spin_down_follows_the_trainer(self):
        d = self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        await self.t.calibration.start("trainer")
        state = await self.until("faster")
        self.assertEqual(state, {"kind": "trainer", "step": "faster", "target": 36})
        d.say(TRAINER_STATUS, [0x14, 1])
        d.say(TRAINER_STATUS, [0x14, 4])
        await self.until("coast")
        d.say(TRAINER_STATUS, [0x14, 2])
        await self.until("done")
        await self.t.calibration.task
        self.assertEqual(d.frames, [b"\0", b"\x13\x01", b"\x08\x01"])
        self.assertEqual(d.listeners, {})
        self.assertIsNone(self.t.owner)

    async def test_spin_down_says_coast_when_the_trainer_does_not(self):
        self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        await self.t.calibration.start("trainer")
        await self.until("faster")
        self.t.samples["kph"] = (36.8, time.monotonic())
        await asyncio.sleep(0.4)
        self.assertEqual(self.t.calibration.state["step"], "faster")
        self.t.samples["kph"] = (37.2, time.monotonic())
        await self.until("coast")

    async def test_spin_down_that_fails_or_is_not_offered(self):
        d = self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        await self.t.calibration.start("trainer")
        await self.until("faster")
        d.say(TRAINER_STATUS, [0x14, 3])
        self.assertEqual((await self.until("failed"))["error"], SPIN_FAILED)
        for chars, answers in (
            ([CONTROL], {}),
            ([TRAINER_STATUS], {}),
            ([CONTROL, TRAINER_STATUS], {0x13: b"\x02"}),
        ):
            self.connect("trainer", chars, answers)
            await self.t.calibration.start("trainer")
            self.assertEqual((await self.until("failed"))["error"], NOT_OFFERED)
        self.connect("trainer", [CONTROL, TRAINER_STATUS], {0: b"\x05"})
        await self.t.calibration.start("trainer")
        error = (await self.until("failed"))["error"]
        self.assertEqual(error, "Another app controls the trainer.")

    async def test_closing_lets_go_of_the_trainer(self):
        d = self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        await self.t.calibration.start("trainer")
        await self.until("faster")
        await self.t.calibration.stop()
        self.assertEqual(d.frames[2:], [b"\x13\x02", b"\x08\x01"])
        self.assertIsNone(self.t.status()["calibration"])
        self.assertEqual(d.listeners, {})

    async def test_a_lost_sensor_ends_it(self):
        d = self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        await self.t.calibration.start("trainer")
        await self.until("faster")
        d.is_connected = False
        self.assertIn("Signal lost", (await self.until("failed"))["error"])

    async def test_zero_offset(self):
        for answer, step, values in (
            (b"\x01" + struct.pack("<h", -12), "done", {"offset": -12}),
            (b"\x01\xff\xff", "done", {"offset": None}),
            (b"\x01", "done", {"offset": None}),
            (b"\x04", "failed", {"error": ZERO_FAILED}),
            (b"\x02", "failed", {"error": NOT_OFFERED}),
        ):
            d = self.connect("powerB", [METER_POINT], {12: answer})
            await self.t.calibration.start("powerB")
            state = await self.until(step)
            self.assertEqual(state, {"kind": "powerB", "step": step, **values})
            await self.t.calibration.task
            self.assertEqual((d.frames, d.listeners), ([b"\x0c"], {}))
        self.connect("powerB", [])
        await self.t.calibration.start("powerB")
        self.assertEqual((await self.until("failed"))["error"], NOT_OFFERED)

    async def test_silence_ends_with_a_time_limit(self):
        self.connect("power", [METER_POINT], {12: None})
        with patch("calibration.ZERO_SECONDS", 0.05):
            await self.t.calibration.start("power")
            self.assertIn("No answer", (await self.until("failed"))["error"])

    async def test_never_during_a_ride_and_a_ride_goes_first(self):
        d = self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        self.t.owner = "rider"
        with self.assertRaisesRegex(ValueError, "Wait for pause"):
            await self.t.calibration.start("trainer")
        self.assertEqual(d.frames, [])
        self.t.owner = None
        await self.t.calibration.start("trainer")
        await self.until("faster")
        self.t.store("trainer", {"watts": 180, "rpm": 90, "kph": 20})
        # Pedaling for the spin down is not a start.
        with self.assertRaisesRegex(ValueError, "Finish the calibration"):
            await self.t.control("rider", 180, start=True, motion="watts")
        self.assertTrue(self.t.calibration.active)
        await self.t.control("rider", 180, start=True)
        self.assertFalse(self.t.calibration.active)
        self.assertEqual(self.t.owner, "rider")
        self.assertEqual(
            d.frames[2:], [b"\x13\x02", b"\x08\x01", b"\0", b"\x07", b"\x05\xb4\0"]
        )

    async def test_a_sleeping_strap_does_not_block_it(self):
        self.connect("trainer", [CONTROL, TRAINER_STATUS], {0x13: SPEEDS})
        locked = asyncio.Event()

        async def retry():
            async with self.t.setup_lock:
                locked.set()
                await asyncio.sleep(60)

        self.t.ble_retry = asyncio.create_task(retry())
        await locked.wait()
        await self.t.calibration.start("trainer")
        await self.until("faster")

    async def test_only_what_can_be_calibrated(self):
        for kind in ("belt", "playLeft", ""):
            with self.assertRaisesRegex(ValueError, "Choose"):
                await self.t.calibration.start(kind)
        with self.assertRaisesRegex(ValueError, "Wake it"):
            await self.t.calibration.start("power")


class Ant(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.t = Trainer()

    async def asyncTearDown(self):
        await self.t.calibration.stop()

    def connect(self, kind):
        radio = Radio()
        radio.present, radio.node = True, object()
        radio.links[kind] = link = AntLink(radio, kind, "ant:17:5")
        link.last = time.monotonic()
        link.sent = []

        async def transfer(page):
            link.sent.append(bytes(page))

        link._transfer = transfer
        self.t.clients[kind] = link
        return link

    until = Bluetooth.until

    async def asked(self, link):
        async with asyncio.timeout(3):
            while not link.sent:
                await asyncio.sleep(0.01)

    async def test_spin_down(self):
        link = self.connect("trainer")
        await self.t.calibration.start("trainer")
        await self.asked(link)
        self.assertEqual(link.sent, [bytes([1, 0x80, 0, 255, 255, 255, 255, 255])])
        page = [2, 0x80, 0x40, 90, *struct.pack("<HH", 10000, 9000)]
        link.pages(bytes(page))
        self.assertEqual((await self.until("faster"))["target"], 36)
        page[2] = 0x80
        link.pages(bytes(page))
        await self.until("coast")
        # Slower again, as it should be.
        page[2] = 0x40
        link.pages(bytes(page))
        await asyncio.sleep(0.05)
        self.assertEqual(self.t.calibration.state["step"], "coast")
        link.pages(bytes([1, 0x80, 0, 90, 0, 0, *struct.pack("<H", 9430)]))
        self.assertEqual((await self.until("done"))["seconds"], 9.4)
        await self.t.calibration.task
        self.assertIsNone(link.pages)
        self.assertEqual(len(link.sent), 1)

    async def test_spin_down_refused_or_stopped(self):
        link = self.connect("trainer")
        await self.t.calibration.start("trainer")
        await self.asked(link)
        link.pages(bytes([1, 0, 0, 255, 255, 255, 255, 255]))
        self.assertEqual((await self.until("failed"))["error"], NOT_OFFERED)
        link = self.connect("trainer")
        await self.t.calibration.start("trainer")
        await self.asked(link)
        await self.t.calibration.stop()
        self.assertEqual(link.sent[-1], calibration_page("trainer", 0))

    async def test_zero_offset(self):
        for page, step, values in (
            ([1, 0xAC, 255, 255, 255, 255, 0xF4, 1], "done", {"offset": 500}),
            ([1, 0xAF, 255, 255, 255, 255, 0, 0], "failed", {"error": ZERO_FAILED}),
        ):
            link = self.connect("power")
            await self.t.calibration.start("power")
            await self.asked(link)
            self.assertEqual(link.sent, [bytes([1, 0xAA, *[255] * 6])])
            # Another message with the same page number
            link.pages(bytes([1, 0x12, 0, 0, 0, 0, 0, 0]))
            link.pages(bytes(page))
            state = await self.until(step)
            self.assertEqual(state, {"kind": "power", "step": step, **values})


if __name__ == "__main__":
    unittest.main()
