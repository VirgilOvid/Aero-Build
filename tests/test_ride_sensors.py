"""Synthetic radio traffic and closed-loop simulations only."""

import struct
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from bleak.uuids import normalize_uuid_16

from catalog import parse_zwo
from sensors import POWER, PowerMatch
from trainer import BIKE, HEART, Trainer


class Pairing(unittest.IsolatedAsyncioTestCase):
    async def test_live_scan_three_ble_roles_replace_and_pin(self):
        t = Trainer()
        channels = {"t": BIKE, "p": POWER, "b": HEART, "b2": HEART}

        def device(i):
            return SimpleNamespace(address=i, name=i)

        async def cached():
            yield device("ghost"), [normalize_uuid_16(0x1818)], "Remembered"

        results = {
            k: (
                device(k),
                SimpleNamespace(service_uuids=[normalize_uuid_16(u)], rssi=-60),
            )
            for k, u in zip(channels, [0x1826, 0x1818, 0x180D, 0x180D])
        }
        callbacks = {}

        def client(dev, **kwargs):
            key = dev.address
            return SimpleNamespace(
                address=key,
                is_connected=True,
                connect=AsyncMock(),
                disconnect=AsyncMock(),
                services=SimpleNamespace(
                    get_characteristic=lambda char: char == channels[key]
                ),
                start_notify=AsyncMock(
                    side_effect=lambda ch, cb: callbacks.update({key: cb})
                ),
            )

        with (
            patch("trainer.known", cached),
            patch("trainer.BleakScanner.discover", AsyncMock(return_value=results)),
            patch("trainer.BleakClient", side_effect=client),
        ):
            self.assertEqual(set(await t.scan()), set(channels))
            for role, key in [("trainer", "t"), ("power", "p"), ("belt", "b")]:
                await t.connect(role, key)
            callbacks["t"](None, struct.pack("<HHHh", 68, 2100, 150, 182))
            for turn in [1, 2]:
                callbacks["p"](None, struct.pack("<HhHH", 32, 190, turn, turn * 720))
            callbacks["b"](None, bytes([0, 130]))
            t.configure({"rpm": "power", "watts": "trainer", "hr": "belt"})
            state = t.status()
            self.assertEqual(
                (state["watts"], state["rpm"], state["hr"]), (182, 85, 130)
            )
            self.assertEqual(state["sources"]["rpm"], "power")
            fail = client(device("b2"))
            fail.connect = AsyncMock(side_effect=TimeoutError)
            with (
                patch("trainer.BleakClient", return_value=fail),
                self.assertRaisesRegex(ValueError, "retained"),
            ):
                await t.connect("belt", "b2")
            self.assertEqual(t.status()["hr"], 130)
            await t.connect("belt", "b2")
            callbacks["b2"](None, bytes([0, 121]))
            callbacks["b"](None, bytes([0, 137]))
            self.assertEqual(t.status()["hr"], 121)
            await t.connect("power", "")
            self.assertNotIn("rpm", t.status())
            self.assertEqual(t.status()["watts"], 182)
            t.configure({"rpm": "auto"})
            self.assertEqual(t.status()["rpm"], 75)

    async def test_prefer_ftms_and_stale_fallback(self):
        t = Trainer()
        t.clients["trainer"] = SimpleNamespace(address="t", is_connected=True)
        with patch("trainer.time.monotonic", return_value=1) as now:
            t.store("trainer", {"watts": 185}, "ftms")
            t.store("trainer", {"watts": 145}, "power")
            self.assertEqual(t.status()["watts"], 185)
            now.return_value = 3
            t.store("trainer", {"watts": 193}, "power")
            self.assertEqual(t.status()["watts"], 193)


class Matching(unittest.TestCase):
    def test_settle_drift_deadband_outliers_and_carry(self):
        for bias in (-12, 12):
            match = PowerMatch()
            value = 200
            for i in range(90):
                meter = value - bias + (90 if i % 13 == 0 else 0)
                new = match.correct(200, value, meter, i, cadence=85)
                if i < 16:
                    self.assertEqual(new, 200)
                self.assertLessEqual(abs(new - value), 2)
                value = new
            self.assertLessEqual(abs(value - bias - 200), 3)
            # The next interval starts from the learned ratio, not from zero.
            carried = round((value - 200) / 200 * 250)
            self.assertEqual(match.correct(250, value, 190, 91), 250 + carried)
            self.assertEqual(match.phase, "settling")
            self.assertEqual(match.correct(250, value, 0, 92), 250 + carried)

    def test_learned_ratio_survives_targets_coasting_and_pause(self):
        match = PowerMatch()
        value = 200
        for i in range(120):
            # The trainer reads 5% above the meter.
            value = match.correct(200, value, round(value * 0.95), i, cadence=88)
        self.assertEqual(value, 208)
        self.assertEqual(match.correct(300, 300, 285, 121), 312)
        self.assertEqual(match.phase, "settling")
        self.assertEqual(match.correct(300, 0, 0, 122), 312)
        self.assertEqual(match.correct(300, 312, 0, 123), 312)
        match.pause()
        self.assertEqual(match.correct(150, 150, 142, 200), 156)
        # New devices start from zero.
        self.assertEqual(PowerMatch().correct(300, 300, 285, 0), 300)

    def test_no_learning_from_skew_repeats_cadence_jumps_or_noisy_data(self):
        for case in ["skew", "repeat", "jump", "scatter"]:
            match = PowerMatch()
            for i in range(80):
                times = {"skew": (i, i - 2), "repeat": (0, 0)}.get(case, (i, i))
                rpm = 85 + int(case == "jump" and i % 2) * 15
                power = 185 + (35 * (-1) ** i if case == "scatter" else 0)
                self.assertEqual(
                    match.correct(200, 200, power, i, stamps=times, cadence=rpm),
                    200,
                    case,
                )

    def test_test_workouts_roundtrip(self):
        root = Path(__file__).resolve().parents[1] / "workouts"
        for duration in (15, 30, 45):
            path = root / f"TEST-ERG-{duration:04d}.zwo"
            row = parse_zwo(path.read_bytes(), path.name, "Local")
            self.assertEqual(sum(b[1] for b in row["blocks"]), duration * 60)
            self.assertTrue(
                all(40 <= b[2] <= 110 and 80 <= int(b[3]) <= 90 for b in row["blocks"])
            )


class ConcurrentMeters(unittest.IsolatedAsyncioTestCase):
    async def test_independent_ble_slots_and_stale_callback(self):
        t = Trainer()
        callbacks = {}

        def client(device, **kwargs):
            return SimpleNamespace(
                address=device.address,
                is_connected=True,
                connect=AsyncMock(),
                disconnect=AsyncMock(),
                services=SimpleNamespace(get_characteristic=lambda c: c == POWER),
                start_notify=AsyncMock(
                    side_effect=lambda ch, cb: callbacks.update({device.address: cb})
                ),
            )

        with patch("trainer.BleakClient", side_effect=client):
            for slot, sensor in [
                ("power", "crank"),
                ("powerB", "pedals"),
                ("powerC", "hub"),
            ]:
                t.devices[sensor] = SimpleNamespace(address=sensor)
                await t.connect(slot, sensor)
            with self.assertRaisesRegex(ValueError, "already assigned"):
                await t.connect("powerC", "crank")
            for sensor, watts in [("pedals", 201), ("crank", 180), ("hub", 226)]:
                callbacks[sensor](None, struct.pack("<Hh", 0, watts))
            t.configure({"mode": "free", "watts": "powerB"})
            s = t.status()
            self.assertEqual(s["watts"], 201)
            self.assertEqual(
                {k: v["watts"] for k, v in s["raw"].items()},
                {"power": 180, "powerB": 201, "powerC": 226},
            )
            self.assertEqual(set(s["powerAgeMs"]), set(s["raw"]))
            await t.connect("power", "")
            callbacks["crank"](None, struct.pack("<Hh", 0, 777))
            self.assertNotIn("power.watts", t.samples)
            self.assertEqual(t.status()["watts"], 201)

    async def test_ant_meters_get_separate_channels_and_type_checks(self):
        import asyncio

        t = Trainer()
        r = t.radio
        r.present = True
        callbacks = {}

        def allocate(typ, num, cb):
            self.assertEqual(typ, 11)
            callbacks[num] = cb
            return num

        with patch.object(r, "allocate", side_effect=allocate):
            for kind, num in [("power", 11), ("powerB", 22)]:
                addr = f"ant:11:{num}"
                t.listing[addr] = {"roles": ["power"], "name": "Meter"}
                await t.connect(kind, addr)
                callbacks[num](bytes([16, 1, 0, 70 + num, 0, 0, 150 + num, 0]))
            await asyncio.sleep(0)
            t.configure({"watts": "powerB", "rpm": "power"})
            self.assertEqual(t.status()["watts"], 172)
            self.assertEqual(t.status()["rpm"], 81)
            self.assertEqual(t.status()["raw"]["power"]["watts"], 161)
            with self.assertRaises(ValueError):
                await r.subscribe("powerC", "ant:17:1", None)
            await t.connect("power", "")
            self.assertEqual(t.status()["watts"], 172)
            self.assertNotIn("rpm", t.status())

    def test_momentary_bias_is_not_a_sustained_error(self):
        match = PowerMatch()
        for i in range(17):
            value = match.correct(200, 200, 200 if i < 11 else 188, i, cadence=90)
        self.assertEqual(value, 200)
        self.assertEqual(match.phase, "holding")
