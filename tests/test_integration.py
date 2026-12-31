"""Protocol and rider-workflow tests. These never scan or control physical equipment."""

import asyncio
import json
import struct
import threading
import unittest
from collections import deque
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from openant.base.message import Message

from ant import AntData, AntLink, Radio, fec, manufacturer
from diagnostics import health
from sensors import PowerMatch, Revolutions
from trainer import BIKE, CONTROL, Trainer


class ControlFixture:
    is_connected = True

    def __init__(self, key, t):
        self.address = key
        self.frames = []
        self.t = t

    async def write_gatt_char(self, char, data, response):
        assert char == CONTROL and response
        self.frames.append(data)
        self.t.response(None, bytes([128, data[0], 1]))


class Sources(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        t = self.t = Trainer()
        for kind in ["trainer", "power", "belt", "combined"]:
            t.clients[kind] = ControlFixture(kind, t)
        t.store("trainer", {"watts": 188, "rpm": 68, "kph": 22.5, "hr": 130})
        t.store("power", {"watts": 193, "rpm": 81})
        t.store("combined", {"rpm": 77, "kph": 30.2})
        t.store("belt", {"hr": 126})
        self.trainer = t.clients["trainer"]

    def test_independent_sources(self):
        t = self.t
        t.configure({"rpm": "power", "kph": "trainer"})
        s = t.status()
        self.assertEqual(
            [s["watts"], s["rpm"], s["hr"], s["kph"]], [188, 81, 126, 22.5]
        )
        t.configure(
            {"watts": "power", "rpm": "trainer", "hr": "trainer", "kph": "combined"}
        )
        s = t.status()
        self.assertEqual(
            [s["watts"], s["rpm"], s["hr"], s["kph"]], [193, 68, 130, 30.2]
        )
        self.assertNotIn("188", json.dumps(health(s)))
        self.assertNotIn("193", json.dumps(health(s)))

    async def test_passive_meter_never_controls_trainer(self):
        t = self.t
        t.configure({"watts": "power", "mode": "free"})
        del t.clients["trainer"]
        await t.control("rider", 180, start=True)
        self.assertTrue(t.status()["owner"])
        self.assertIsNone(t.target)
        await t.control("rider", None)
        self.assertEqual(self.trainer.frames, [])

    async def test_classic_trainer_motion_uses_separate_meter(self):
        t = self.t
        t.configure({"watts": "power", "rpm": "power", "mode": "free"})
        del t.clients["trainer"]
        for trigger in ("watts", "rpm", "both", "kph"):
            await t.control("rider", 180, start=True, motion=trigger)
            self.assertEqual(t.status()["watts"], 193)
            self.assertTrue(t.status()["owner"])
            await t.control("rider", None)
        self.assertEqual(self.trainer.frames, [])

    async def test_cadence_or_speed_only_is_explicit_and_passive(self):
        t = self.t
        for metric in ("rpm", "kph"):
            t.configure({"mode": "free", "watts": metric})
            await t.control("rider", 180, start=True, motion=metric)
            self.assertNotIn("watts", t.status())
            self.assertTrue(t.status()["owner"])
            await t.control("rider", None)
            t.configure({"mode":"erg"})
            self.assertEqual(t.route["watts"], "trainer")
            with self.assertRaises(ValueError):
                t.configure({"watts":metric})
        self.assertEqual(self.trainer.frames, [])

    async def test_motion_start_rechecks_stop_and_unconfirmed_release(self):
        t = self.t
        t.store("trainer", {"watts": 0})
        with self.assertRaisesRegex(ValueError, "Motion signal"):
            await t.control("rider", 180, start=True, motion="watts")
        t.release_unconfirmed = True
        with self.assertRaisesRegex(ValueError, "Motion signal"):
            await t.control("rider", 180, start=True, motion="rpm")
        self.assertFalse(t.owner)
        self.assertEqual(self.trainer.frames, [])

    async def test_match_requires_both_and_releases_on_lost_meter(self):
        t = self.t
        t.configure({"mode": "match"})
        self.assertEqual(t.route["watts"], "power")
        await t.control("rider", 185, start=True)
        with self.assertRaisesRegex(ValueError, "Pause"):
            t.configure({"mode": "free"})
        t.clients["power"].is_connected = False
        self.assertNotIn("watts", t.status())
        with self.assertRaises(ValueError):
            await t.control("rider", 185)
        self.assertIsNone(t.owner)
        self.assertEqual(self.trainer.frames[-1], b"\x08\x01")
        self.assertEqual(t.clients["power"].frames, [])

    async def test_meter_b_drives_match_even_if_a_is_gone_and_c_is_erratic(self):
        t = self.t
        t.clients["powerB"] = ControlFixture("pedals", t)
        t.clients["powerC"] = ControlFixture("hub", t)
        t.store("powerB", {"watts": 201, "rpm": 90})
        t.store("powerC", {"watts": 475, "rpm": 140})
        t.configure({"mode": "match", "watts": "powerB", "rpm": "power"})
        t.clear_samples("power")
        await t.control("ride", 200, start=True)
        self.assertEqual(t.status()["watts"], 201)
        self.assertEqual(t.status()["sources"]["watts"], "powerB")
        self.assertEqual(self.trainer.frames[-1], bytes([5, 200, 0]))
        t.clients["powerC"].is_connected = False
        await t.control("ride", 200)
        self.assertTrue(t.owner)
        t.clients["powerC"].is_connected = True
        t.clients["powerB"].is_connected = False
        with self.assertRaises(ValueError):
            await t.control("ride", 200)
        self.assertFalse(t.owner)
        self.assertEqual(self.trainer.frames[-1], b"\x08\x01")

    async def test_erg_does_not_chase_meter_watts(self):
        t = self.t
        t.configure({"mode": "erg", "watts": "power"})
        for index, watts in enumerate((142, 409, 238, 260)):
            t.store("power", {"watts": watts})
            await t.control("ride", 238, start=index == 0)
            self.assertEqual(t.status()["watts"], watts)
        self.assertEqual([frame for frame in self.trainer.frames if frame[0]==5], [bytes([5,238,0])])
        await t.control("ride", None)

    async def test_trainer_can_keep_watts_when_meter_only_supplies_cadence(self):
        t = self.t
        t.configure({"rpm": "power"})
        await t.control("ride", 200, start=True)
        t.clients["power"].is_connected = False
        await t.control("ride", 210)
        self.assertEqual(t.status()["watts"], 188)
        self.assertNotIn("rpm", t.status())
        await t.control("ride", None)

    async def test_unsupported_capability_sends_nothing(self):
        self.t.features = {"erg": False}
        with self.assertRaisesRegex(ValueError, "Unsupported trainer"):
            await self.t.control("ride", 230, start=True)
        self.assertEqual(self.trainer.frames, [])

    async def test_grade_and_resistance(self):
        self.t.configure({"mode": "grade", "level": -1.5})
        await self.t.control("ride", 200, start=True)
        self.assertEqual(
            self.trainer.frames[-1], bytes([17]) + struct.pack("<hhBB", 0, -150, 40, 51)
        )
        await self.t.control("ride", None)
        self.t.configure({"mode": "resistance", "level": 12.5})
        await self.t.control("ride", 200, start=True)
        self.assertEqual(self.trainer.frames[-1], bytes([4, 125, 0]))
        for mode, level in [("grade", 18), ("resistance", 101)]:
            await self.t.control("ride", None)
            with self.assertRaises(ValueError):
                self.t.configure({"mode": mode, "level": level})

    async def test_ftms_capabilities_do_not_depend_on_brand(self):
        for name in ["Wahoo KICKR", "Elite", "Tacx", "Indoor Bike 001", "Unbranded"]:
            fake = MagicMock(name=name)
            fake.services.get_characteristic.side_effect = lambda k: (
                k if k in (BIKE, CONTROL) or k.startswith("00002acc") else None
            )
            fake.read_gatt_char = AsyncMock(return_value=bytes([0] * 4 + [8, 0, 0, 0]))
            fake.start_notify = AsyncMock()
            await self.t.subscribe("trainer", fake)
            self.assertEqual(
                self.t.features, {"erg": True, "grade": False, "resistance": False}
            )
            self.assertEqual(fake.start_notify.await_count, 2)

    async def test_trainer_without_control_still_supplies_data(self):
        fake = MagicMock()
        fake.services.get_characteristic.side_effect = lambda k: k == BIKE
        fake.start_notify = AsyncMock()
        await self.t.subscribe("trainer", fake)
        self.assertFalse(self.t.features["erg"])
        self.assertEqual(fake.start_notify.await_count, 1)

    async def test_queued_bluetooth_packets_cannot_cross_assignments(self):
        t = self.t
        old = MagicMock(is_connected=True, start_notify=AsyncMock())
        old.services.get_characteristic.side_effect = lambda k: k in (BIKE, CONTROL)
        await t.subscribe("trainer", old)
        measurement, response = [
            entry.args[1] for entry in old.start_notify.await_args_list
        ]
        t.op = 5
        t.pending = asyncio.get_running_loop().create_future()
        for active in (False, True):
            if active:
                t.clients["trainer"] = old
            measurement(None, struct.pack("<HHh", 64, 2100, 77))
            response(None, bytes([128, 5, 1]))
            self.assertEqual(t.samples["watts"][0], 77 if active else 188)
            self.assertEqual(t.pending.done(), active)
        old.is_connected = False
        measurement(None, struct.pack("<HHh", 64, 2100, 350))
        self.assertEqual(t.samples["watts"][0], 77)

    def test_match_bounded_offset_carries_within_new_bound(self):
        m = PowerMatch()
        for step in range(105):
            value = m.correct(200, 200 + m.offset, 175 + m.offset, step)
            if step <= 5:
                self.assertLessEqual(value, 204)
        self.assertEqual(value, 216)
        # 8% of 180 W caps the carried correction at 14 W.
        self.assertEqual(m.correct(180, 175, 140, 106), 194)
        self.assertEqual(m.correct(180, 170, 0, 108), 194)
        self.assertEqual(m.correct(1990, 1990, 1980, 109), 2000)

    async def test_match_keeps_learned_bias_across_pause_until_devices_change(self):
        t = self.t
        t.configure({"mode": "match"})
        await t.control("ride", 200, start=True)
        learned = t.match
        learned.ratio = 0.05
        await t.control("ride", None)
        self.assertIs(t.match, learned)
        self.assertEqual(t.status()["matchPhase"], "settling")
        await t.control("ride", 240, start=True)
        self.assertEqual(self.trainer.frames[-1], bytes([5]) + struct.pack("<h", 252))
        await t.control("ride", None)
        t.clients["power"] = ControlFixture("other meter", t)
        await t.control("ride", 240, start=True)
        self.assertIsNot(t.match, learned)
        self.assertEqual(self.trainer.frames[-1], bytes([5]) + struct.pack("<h", 240))
        await t.control("ride", None)

    def test_wheel_and_crank_wraparound(self):
        m = Revolutions()
        first = struct.pack("<HhIHHH", 48, 0, 0xFFFFFFFF, 65000, 65535, 65000)
        second = struct.pack("<HhIHHH", 48, 173, 1, 1512, 0, 488)
        self.assertEqual(m.parse(first, True, 2.1), {"watts": 0})
        self.assertEqual(
            m.parse(second, True, 2.1), {"watts": 173, "rpm": 60, "kph": 15.1}
        )
        m = Revolutions()
        m.parse(struct.pack("<BHH", 2, 12, 100), False, 2.1)
        self.assertEqual(
            m.parse(struct.pack("<BHH", 2, 15, 2148), False, 2.1), {"rpm": 90}
        )


class AntPackets(unittest.IsolatedAsyncioTestCase):
    def test_telemetry(self):
        self.assertEqual(
            AntData(17).parse([25, 10, 82, 100, 1, 0x42, 0x81, 0], 2.1, 0),
            {"rpm": 82, "watts": 322},
        )
        self.assertEqual(
            AntData(17).parse([16, 0, 0, 0, 0x10, 0x27, 255, 0], 2.1, 0), {"kph": 36}
        )
        self.assertEqual(
            AntData(11).parse([16, 0, 0, 94, 0, 0, 0x39, 1], 2.1, 0),
            {"watts": 313, "rpm": 94},
        )
        self.assertEqual(AntData(120).parse([0] * 7 + [135], 2.1, 0), {"hr": 135})
        self.assertEqual(AntData(11).parse([16] + [255] * 7, 2.1, 0), {})
        self.assertEqual(AntData(17).parse([25] + [255] * 7, 2.1, 0), {})
        self.assertEqual(manufacturer(51), "4iiii")
        self.assertEqual(manufacturer(86), "Elite")

    def test_stationary_combined_does_not_convert_lifetime_totals(self):
        sensor = AntData(121)
        packet = struct.pack("<HHHH", 54, 35278, 120, 3426)
        self.assertEqual(sensor.parse(packet, 2.105, 0), {})
        self.assertEqual(sensor.parse(packet, 2.105, 1), {})
        self.assertEqual(sensor.parse(packet, 2.105, 3), {"rpm": 0, "kph": 0})
        moving = struct.pack("<HHHH", 54 + 2048, 35281, 120 + 1024, 3431)
        self.assertEqual(sensor.parse(moving, 2.105, 4), {"rpm": 90, "kph": 37.9})

    def test_control_pages(self):
        self.assertEqual(fec("erg", 250), bytes([49, 255, 255, 255, 255, 255, 232, 3]))
        self.assertEqual(fec("grade", 0), bytes([51, 255, 255, 255, 255, 32, 78, 255]))
        self.assertEqual(
            fec("resistance", 2.5), bytes([48, 255, 255, 255, 255, 255, 255, 5])
        )
        with self.assertRaises(ValueError):
            fec("erg", 99999)

    async def test_ant_delivery_confirmed_or_failed_no_retry_loop(self):
        r = Radio()
        node = r.node = SimpleNamespace(
            _event_cond=threading.Condition(), _events=deque(), ant=MagicMock()
        )
        r.present = True
        link = r.links["trainer"] = AntLink(r, "trainer", "ant:17:1")
        link.channel = SimpleNamespace(id=2)
        for code in (
            Message.Code.EVENT_TRANSFER_TX_COMPLETED,
            Message.Code.EVENT_TRANSFER_TX_FAILED,
        ):

            def response(msg, code=code):
                self.assertEqual(msg._id, Message.ID.ACKNOWLEDGED_DATA)
                self.assertEqual(bytes(msg._data), bytes([2]) + fec("erg", 210))
                node._events.append((2, code, [code]))

            node.ant.write_message.side_effect = response
            if code == Message.Code.EVENT_TRANSFER_TX_COMPLETED:
                await link.send("erg", 210)
            else:
                with self.assertRaises(ValueError):
                    await link.send("erg", 210)
        self.assertEqual(node.ant.write_message.call_count, 2)
