import asyncio
import io
import json
import struct
import time
import unittest
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from aero import HOST, URL, api, athlete_profile, local_only
from catalog import parse_zwo
from trainer import CONTROL, Trainer, bike_data
from workouts.update import merge, pack, read_archive, unpack


def zwo(content):
    return f"<workout_file><name>Fixture</name><workout>{content}</workout></workout_file>".encode()


class CatalogTests(unittest.TestCase):
    def test_zwo(self):
        ride = parse_zwo(
            zwo(
                '<Warmup Duration="121" PowerLow=".5" PowerHigh=".8"/>'
                '<IntervalsT Repeat="3" OnDuration="45" OffDuration="20" OnPower="1.1" OffPower=".5"/>'
                '<Cooldown Duration="45" PowerLow=".7" PowerHigh=".4"/>'
            ),
            "sample",
        )
        blocks = ride["blocks"]
        self.assertEqual(sum(b[1] for b in blocks), 121 + 3 * 65 + 45)
        self.assertEqual(len([b for b in blocks if b[2] == 110]), 3)
        self.assertLess(blocks[0][2], blocks[1][2])
        self.assertLess(blocks[-1][2], blocks[-2][2])

    def test_archive(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w") as z:
            for i, block in enumerate(
                [
                    '<SteadyState Duration="20" Power=".55"/>',
                    '<FreeRide Duration="100"/>',
                    "<bad",
                    '<SteadyState Duration="20" Power="50"/>',
                ]
            ):
                z.writestr(f"repo/src/workouts/{i}.zwo", zwo(block))
            z.writestr("other/ignored.zwo", b"bad")
            z.comment = b"7c8d54f6e3df0000"
        rows, skipped, revision = read_archive(data.getvalue())
        self.assertEqual((skipped, revision), (3, "7c8d54f6e3df"))
        self.assertEqual(rows, [["0.zwo", "Fixture", "", [["Steady", 20, 55, None]]]])

    def test_a_new_library_keeps_what_plans_may_hold(self):
        old = [["a.zwo", "Old", "", []], ["gone.zwo", "Gone", "", []]]
        rows, kept = merge([["b.zwo", "B", "", []], ["a.zwo", "New", "", []]], old)
        self.assertEqual([row[1] for row in rows], ["New", "B", "Gone"])
        self.assertEqual(kept, 1)
        self.assertEqual(unpack(pack(rows)), rows)
        self.assertEqual(pack(rows), pack(rows))


class FakeBike:
    address = "Test"
    is_connected = True

    def __init__(self, trainer):
        self.trainer = trainer
        self.sent = []
        self.fail = False

    async def write_gatt_char(self, char, data, response):
        assert char == CONTROL and response
        self.sent.append(data)
        self.trainer.response(
            None, bytes([128, data[0], 4 if self.fail and data[0] == 5 else 1])
        )


class TrainerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.trainer = Trainer()
        self.bike = FakeBike(self.trainer)
        self.trainer.clients["trainer"] = self.bike
        self.trainer.clients["belt"] = self.bike
        self.trainer.update(None, struct.pack("<HHHhB", 0x244, 2100, 184, 240, 130))

    def test_packet(self):
        status = self.trainer.status()
        self.assertEqual((status["watts"], status["rpm"], status["hr"]), (240, 92, 130))
        self.trainer.pulse(None, b"\x01\x97\x00")
        self.assertEqual(self.trainer.status()["hr"], 151)
        self.assertEqual(bike_data(struct.pack("<Hh", 65, -1)), {"watts": 0})
        with self.assertRaises(ValueError):
            bike_data(b"\x40\x00")

    async def test_control(self):
        await self.trainer.control("one", 240, start=True)
        await self.trainer.control("one", 240)
        with self.assertRaises(ValueError):
            await self.trainer.control("two", 250)
        await self.trainer.control("one", 300)
        await self.trainer.control("one", None)
        self.assertEqual(
            self.bike.sent,
            [b"\x00", b"\x07", b"\x05\xf0\x00", b"\x05\x2c\x01", b"\x08\x01"],
        )

    async def test_rejected_target(self):
        self.bike.fail = True
        with self.assertRaises(ValueError):
            await self.trainer.control("one", 240, start=True)
        self.assertIsNone(self.trainer.owner)
        self.assertEqual(self.bike.sent[-1], b"\x08\x01")

    async def test_stale(self):
        await self.trainer.control("one", 220, start=True)
        self.trainer.samples["watts"] = (230, time.monotonic() - 6)
        with self.assertRaises(ValueError):
            await self.trainer.control("one", 220)
        self.assertIsNone(self.trainer.target)

    async def test_watchdog(self):
        await self.trainer.control("one", 220, start=True)
        self.trainer.last -= 5
        task = asyncio.create_task(self.trainer.watchdog())
        try:
            await asyncio.sleep(0.65)
            self.assertIsNone(self.trainer.target)
        finally:
            task.cancel()
        frames = list(self.bike.sent)
        with self.assertRaisesRegex(ValueError, "Press Play"):
            await self.trainer.control("one", 210)
        self.assertEqual(self.bike.sent, frames)
        await self.trainer.control("one", 210, start=True)
        self.assertEqual(self.trainer.target, 210)
        await self.trainer.control("one", None)

    async def test_expired_heartbeat_before_watchdog_runs(self):
        await self.trainer.control("rider", 170, start=True)
        self.trainer.last -= 5
        with self.assertRaisesRegex(ValueError, "heartbeat expired"):
            await self.trainer.control("rider", 210)
        self.assertIsNone(self.trainer.owner)
        self.assertEqual(self.bike.sent[-1], b"\x08\x01")
        self.assertEqual(len(self.bike.sent), 4)

    async def test_failed_release_remains_visible_after_duplicate_stop(self):
        await self.trainer.control("rider", 170, start=True)
        with (
            patch.object(
                self.bike, "write_gatt_char", AsyncMock(side_effect=TimeoutError)
            ),
            self.assertRaises(TimeoutError),
        ):
            await self.trainer.control("rider", None)
        self.assertIsNone(self.trainer.owner)
        await self.trainer.control("rider", None)
        self.assertTrue(self.trainer.status()["releaseUnconfirmed"])
        await self.trainer.control("rider", 170, start=True)
        await self.trainer.control("rider", None)
        self.assertFalse(self.trainer.status()["releaseUnconfirmed"])


class ProviderTests(unittest.IsolatedAsyncioTestCase):
    async def test_athlete_import_uses_indoor_cycling_and_only_profile_fields(self):
        req = MagicMock(
            match_info={"op": "athlete"},
            json=AsyncMock(return_value={"key": "sample"}),
        )
        data = {
            "name": " Test Rider ",
            "email": "private",
            "icu_weight": 80.25,
            "icu_resting_hr": 52,
            "sportSettings": [
                {"types": ["Run"], "ftp": 330, "max_hr": 194},
                {"types": ["Ride"], "ftp": 260, "max_hr": 183},
                {"types": ["VirtualRide"], "ftp": 250, "indoor_ftp": 245},
            ],
        }
        with patch("aero.fetch", AsyncMock(return_value=data)) as call:
            res = await api(req)
        self.assertEqual(
            call.call_args.args[1:], ("GET", "https://intervals.icu/api/v1/athlete/0")
        )
        self.assertEqual(res.status, 200)
        self.assertEqual(
            json.loads(res.text),
            {
                "name": "Test Rider",
                "ftp": 245,
                "maxHr": 183,
                "weightKg": 80.25,
                "restingHr": 52,
            },
        )

    def test_invalid_or_missing_profile_fields_are_skipped(self):
        data = {
            "name": "  ",
            "icu_weight": 0,
            "icu_resting_hr": "n/a",
            "sportSettings": [
                None,
                {"types": ["Run"], "ftp": 280, "max_hr": 175},
                {
                    "types": ["Ride", "VirtualRide"],
                    "indoor_ftp": 900,
                    "ftp": 224,
                    "max_hr": 300,
                },
            ],
        }
        self.assertEqual(athlete_profile(data), {"ftp": 224})
        self.assertEqual(athlete_profile({"sportSettings": None}), {})
        self.assertEqual(
            athlete_profile({"firstname": "Jo", "lastname": "Li", "weight": 72}),
            {"name": "Jo Li", "weightKg": 72},
        )

    async def test_boundaries(self):
        from aiohttp.web import HTTPForbidden

        for host, origin, header in [
            (HOST, "https://other.example", "1"),
            ("other.example", URL, "1"),
            (HOST, URL, ""),
        ]:
            req = MagicMock(
                host=host,
                path="/api/status",
                headers={"Origin": origin, "X-Aero": header},
            )
            with self.assertRaises(HTTPForbidden):
                await local_only(req, AsyncMock())

    async def test_wellness(self):
        req = MagicMock(
            match_info={"op": "wellness"},
            json=AsyncMock(return_value={"key": "sample", "day": "2026-12-15"}),
        )
        with patch(
            "aero.fetch",
            AsyncMock(
                return_value={
                    "ctl": 45,
                    "hrv": 60,
                    "restingHR": 52,
                    "sleepSecs": 26000,
                    "comments": "private",
                }
            ),
        ) as call:
            res = await api(req)
            self.assertEqual(res.status, 200)
            wellness = json.loads(res.text)
            self.assertEqual(wellness["ctl"], 45)
            self.assertEqual(wellness["hrv"], 60)
            self.assertEqual(wellness["restingHR"], 52)
            self.assertEqual(wellness["sleepSecs"], 26000)
            self.assertNotIn("private", res.text)
            self.assertTrue(
                call.call_args.args[2].endswith("/athlete/0/wellness/2026-12-15")
            )

    async def test_wellness_of_the_days_before(self):
        req = MagicMock(
            match_info={"op": "wellness"},
            json=AsyncMock(
                return_value={
                    "key": "sample",
                    "from": "2026-10-16",
                    "day": "2026-12-15",
                }
            ),
        )
        past = [
            {"id": "2026-12-14", "hrv": 64, "ctl": 51.5, "ctlLoad": 80, "comments": "private"},
            {"id": "2026-12-15", "hrv": 60},
        ]
        with patch("aero.fetch", AsyncMock(side_effect=[{"hrv": 60}, past])) as call:
            res = await api(req)
        self.assertEqual(
            json.loads(res.text)["past"],
            [
                {
                    "day": "2026-12-14",
                    "hrv": 64,
                    "restingHR": None,
                    "sleepSecs": None,
                    "ctl": 51.5,
                    "atl": None,
                    "load": 80,
                }
            ],
        )
        self.assertNotIn("private", res.text)
        self.assertEqual(
            call.call_args.kwargs["params"],
            {"oldest": "2026-10-16", "newest": "2026-12-15"},
        )
        # Today counts without the days before.
        with patch(
            "aero.fetch", AsyncMock(side_effect=[{"hrv": 60}, ValueError("HTTP 500")])
        ):
            res = await api(req)
        self.assertEqual(json.loads(res.text)["hrv"], 60)
        self.assertEqual(json.loads(res.text)["past"], [])

    async def test_streams(self):
        body = {"key": "sample", "from": "2026-09-23", "day": "2026-12-21"}
        req = MagicMock(
            match_info={"op": "activities"}, json=AsyncMock(return_value=body)
        )
        row = {"id": 7, "start_date_local": "2026-12-14T18:00:00", "type": "Ride"}
        more = {"distance": 0, "icu_distance": 8047, "calories": 610}
        streams = {"stream_types": ["time", "latlng"]}
        rows = [{**row, "trainer": True, "stream_types": ["time"]}, row, {"id": 9}]
        rows[1] = {**row, **more, **streams}
        with patch("aero.fetch", AsyncMock(return_value=rows)):
            res = await api(req)
        self.assertEqual(
            [(x["type"], x["trainer"]) for x in json.loads(res.text)],
            [("Ride", True), ("Ride", False)],
        )
        self.assertEqual(
            [(x["meters"], x["kcal"], x["map"]) for x in json.loads(res.text)],
            [(None, None, False), (8047, 610, True)],
        )
        # Years of them come with fewer fields, or whole if the days are missing.
        req = MagicMock(
            match_info={"op": "activities"},
            json=AsyncMock(return_value={**body, "brief": True}),
        )
        with patch("aero.fetch", AsyncMock(return_value=[row])) as call:
            res = await api(req)
        self.assertEqual(len(json.loads(res.text)), 1)
        self.assertEqual(call.await_count, 1)
        self.assertIn("stream_types", call.call_args.kwargs["params"]["fields"])
        with patch("aero.fetch", AsyncMock(side_effect=[[{"id": 7}], [row]])) as call:
            res = await api(req)
        self.assertEqual(len(json.loads(res.text)), 1)
        self.assertNotIn("fields", call.call_args.kwargs["params"])
        body = {"key": "sample", "id": "i123"}
        req = MagicMock(
            match_info={"op": "streams"}, json=AsyncMock(return_value=body)
        )
        rows = [
            {"type": "time", "data": [0, 1, 2], "valueType": "x"},
            {"type": "watts", "data": [100, None, 210]},
            {"type": "latlng", "data": [57.01], "data2": [9.97]},
            {"type": "cadence", "data": None},
        ]
        with patch("aero.fetch", AsyncMock(return_value=rows)) as call:
            res = await api(req)
        self.assertEqual(
            json.loads(res.text), {"time": [0, 1, 2], "watts": [100, None, 210]}
        )
        self.assertEqual(
            call.call_args.args[2],
            "https://intervals.icu/api/v1/activity/i123/streams.json",
        )
        self.assertEqual(
            call.call_args.kwargs["params"],
            {"types": "time,watts,heartrate,cadence,velocity_smooth"},
        )
        req.match_info["op"] = "track"
        points = [[57.01, 9.97], None, [57.02, None], [57.03, 9.99]]
        for data, places in (
            ({"latlngs": points, "bounds": []}, [[57.01, 9.97], [57.03, 9.99]]),
            ({"latlngs": None}, []),
            (None, []),
        ):
            with patch("aero.fetch", AsyncMock(return_value=data)) as call:
                res = await api(req)
            self.assertEqual(json.loads(res.text), places)
            self.assertEqual(
                call.call_args.args[2],
                "https://intervals.icu/api/v1/activity/i123/map",
            )
        body["id"] = "../athlete"
        for op in ("streams", "track"):
            req.match_info["op"] = op
            with patch("aero.fetch", AsyncMock()) as call:
                res = await api(req)
            self.assertNotEqual(res.status, 200)
            call.assert_not_called()

    async def test_calendar(self):
        """The same requests as on the phone (tests/mobile-intervals.test.mjs)."""
        vectors = json.loads((Path(__file__).parent / "vectors/calendar.json").read_text("utf-8"))
        body = {"key": "sample", **vectors["body"]}
        req = MagicMock(match_info={"op": "calendar"}, json=AsyncMock(return_value=body))
        with patch("aero.fetch", AsyncMock(side_effect=[vectors["there"], [], {}])) as call:
            res = await api(req)
        self.assertEqual(json.loads(res.text), {"added": 2, "removed": 3})
        events = "https://intervals.icu/api/v1/athlete/0/events"
        self.assertEqual(
            [c.args[1:] for c in call.call_args_list],
            [("GET", events), ("POST", events + "/bulk"), ("PUT", events + "/bulk-delete")],
        )
        look, add, remove = [c.kwargs for c in call.call_args_list]
        self.assertEqual(
            look["params"],
            {"oldest": "2027-01-04", "newest": "2028-05-18", "category": "WORKOUT"},
        )
        self.assertEqual(add["json"], vectors["created"])
        self.assertEqual(
            add["params"],
            {"upsert": "true", "upsertOnUid": "false", "updatePlanApplied": "false"},
        )
        self.assertEqual(remove["json"], vectors["removed"])
        # Nothing to do, nothing to send.
        first = body["events"][0]
        body["events"] = [first]
        with patch("aero.fetch", AsyncMock(return_value=[{"id": 1, "external_id": first["id"]}])) as call:
            res = await api(req)
        self.assertEqual(json.loads(res.text), {"added": 0, "removed": 0})
        self.assertEqual(call.await_count, 1)
        body["events"] = [{**first, "id": f"aero-2027-02-01.run-{i}"} for i in range(120)]
        with patch("aero.fetch", AsyncMock(return_value=[])) as call:
            await api(req)
        self.assertEqual([len(c.kwargs["json"]) for c in call.call_args_list[1:]], [50, 50, 20])
        for wrong in ({"id": "mine"}, {"day": "../x"}, {"type": "Note"}):
            body["events"] = [{**first, **wrong}]
            with patch("aero.fetch", AsyncMock()) as call:
                res = await api(req)
            self.assertNotEqual(res.status, 200)
            call.assert_not_called()

    async def test_upload(self):
        req = MagicMock(
            match_info={"op": "upload"},
            json=AsyncMock(
                return_value={
                    "key": "sample",
                    "name": "Test",
                    "rpe": 5,
                    "tcx": "<TrainingCenterDatabase/>",
                }
            ),
        )
        with patch("aero.ClientSession") as client:
            post = client.return_value.__aenter__.return_value.post = MagicMock()
            post.return_value.__aenter__.return_value.status = 201
            res = await api(req)
            self.assertEqual(res.status, 200)
            self.assertIn("false", res.text)
            self.assertTrue(post.call_args.args[0].endswith("/activities"))
            self.assertTrue(post.call_args.kwargs["data"].is_multipart)

    async def test_athlete(self):
        req = MagicMock(
            match_info={"op": "athlete"},
            json=AsyncMock(return_value={"key": "sample"}),
        )
        with patch(
            "aero.fetch",
            AsyncMock(
                return_value={
                    "icu_weight": 74.2,
                    "icu_resting_hr": 48,
                    "sportSettings": [
                        {
                            "types": ["Ride", "VirtualRide"],
                            "ftp": 265,
                            "lthr": 171,
                            "max_hr": 189,
                            "mmp_model": {"ftp": 268, "wPrime": 18500},
                        }
                    ],
                }
            ),
        ) as call:
            res = await api(req)
            self.assertEqual(res.status, 200)
            self.assertIn('"ftp": 265', res.text)
            self.assertIn('"lthr": 171', res.text)
            self.assertIn('"weightKg": 74.2', res.text)
            self.assertTrue(call.call_args.args[2].endswith("/athlete/0"))
