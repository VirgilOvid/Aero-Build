"""Exercise imports and ride recovery against a disposable database."""

import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fit_tool.fit_file import FitFile
from fit_tool.profile.messages.event_message import EventMessage
from fit_tool.profile.messages.record_message import RecordMessage
from fit_tool.profile.messages.session_message import SessionMessage
from fit_tool.profile.profile_type import EventType

from catalog import local_files
from storage import account_data, change_account_data, connect, fit_bytes, fit_dir, record


class RidesFolder(unittest.TestCase):
    def test_a_mac_keeps_rides_out_of_documents(self):
        home = Path(self.enterContext(TemporaryDirectory()))
        (home / "Documents").mkdir()
        self.enterContext(patch.dict("os.environ", AERO_TEST="", AERO_FIT_DIR=""))
        self.enterContext(patch("storage.Path.home", return_value=home))
        for system, folder in {
            "linux": home / "Documents",
            "win32": home / "Documents",
            "darwin": home,
        }.items():
            with patch("storage.sys.platform", system):
                self.assertEqual(fit_dir(), folder / "Aero Rides")


class Recordings(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(TemporaryDirectory())
        self.enterContext(patch("storage.DB", Path(directory) / "rides.sqlite3"))

    def test_a_damaged_ride_leaves_the_others_alone(self):
        ride = {"log": {"id": "good", "start": 1710000000000}, "samples": []}
        record({"action": "finish", "id": "good", "data": ride})
        with closing(connect()) as conn, conn:
            conn.execute("DROP INDEX IF EXISTS logs")
            for name, data in {"cut": '{"log": {"id": "cu', "undated": '{"log": {"id": "undated"}}'}.items():
                conn.execute("INSERT INTO records VALUES ('local',?,1,?)", (name, data))
        self.assertEqual([log["id"] for log in record({"action": "logs"})], ["good", "undated"])
        self.assertEqual(set(record({"action": "ids"})), {"good", "undated"})
        self.assertEqual(set(account_data()["rides"]), {"good", "undated"})
        record({"action": "finish", "id": "next", "data": {**ride, "log": {"id": "next", "start": 1710000000001}}})
        self.assertEqual(record({"action": "logs"})[0]["id"], "next")

    def test_finish_replaces_checkpoint_and_keeps_ride_ftp(self):
        ride = {"ftp": 225, "samples": [[1710000000000, 110, None, 88]]}
        record({"action": "put", "id": "pending", "data": ride})
        self.assertEqual(record({"action": "logs"}), [])
        self.assertEqual(record({"action": "get", "id": "pending"}), ride)
        saved = {**ride, "log": {"id": "a", "start": 1710000000000, "ftp": 225}}
        record({"action": "finish", "id": "a", "data": saved})
        self.assertIsNone(record({"action": "get", "id": "pending"}))
        self.assertEqual(record({"action": "get", "id": "a"}), saved)
        self.assertEqual(record({"action": "logs"}), [saved["log"]])
        record({"action": "delete", "id": "a"})
        self.assertEqual(record({"action": "logs"}), [])
        self.assertEqual(record({"action": "deleted"}), ["a"])
        # The account can bring it back.
        record({"action": "add", "id": "a", "data": saved})
        self.assertEqual(record({"action": "deleted"}), [])
        # Deletions from the account are kept for the phone too. The unfinished ride isn't one.
        record({"action": "put", "id": "pending", "data": ride})
        record({"action": "delete", "id": "pending"})
        change_account_data({}, {"a": None}, None)
        self.assertIsNone(record({"action": "get", "id": "a"}))
        self.assertEqual(record({"action": "deleted"}), ["a"])
        # A ride from Intervals.icu that counts again is saved again.
        record({"action": "put", "id": "a", "data": saved})
        self.assertEqual(record({"action": "deleted"}), [])

    def test_a_damaged_ride_does_not_stop_the_others(self):
        ride = {"ftp": 225, "samples": [], "log": {"id": "a", "start": 1710000000000}}
        record({"action": "put", "id": "a", "data": ride})
        with closing(connect()) as conn, conn:
            conn.execute("DROP INDEX logs")
            conn.execute("INSERT INTO records VALUES ('local','bad',1,'{\"log\":')")
        # The database opens without its index, and the ride is there.
        self.assertEqual(record({"action": "get", "id": "a"}), ride)
        record({"action": "put", "id": "b", "data": ride})
        self.assertEqual(record({"action": "get", "id": "b"}), ride)

    def test_invalid_finish_rolls_back_without_losing_checkpoint(self):
        record({"action": "put", "id": "pending", "data": {"ftp": 240}})
        with self.assertRaises(TypeError):
            record({"action": "finish", "id": "broken", "data": {"log": object()}})
        self.assertEqual(record({"action": "get", "id": "pending"}), {"ftp": 240})
        self.assertIsNone(record({"action": "get", "id": "broken"}))

    def test_classic_trainer_fit_omits_unmeasured_power(self):
        fit = FitFile.from_bytes(fit_bytes([[1710000000000, None, 120, 89, 18]]), check_crc=True)
        messages = [r.message for r in fit.records]
        point, = [m for m in messages if isinstance(m, RecordMessage)]
        session, = [m for m in messages if isinstance(m, SessionMessage)]
        self.assertIsNone(point.power)
        self.assertIsNone(session.avg_power)
        self.assertEqual((point.cadence, point.speed), (89, 5))

    def test_fit_crc_measurements_and_pause(self):
        samples = [
            [1710000000000, 99, None, 78, 15.32],
            [1710000001000, 100, 120, 80, 18],
            [1710000009000, 77, 119, 258, None],
        ]
        fit = FitFile.from_bytes(fit_bytes(samples), check_crc=True)
        messages = [r.message for r in fit.records]
        records = [m for m in messages if isinstance(m, RecordMessage)]
        self.assertEqual([m.power for m in records], [99, 100, 77])
        self.assertEqual([m.heart_rate for m in records], [None, 120, 119])
        self.assertEqual([m.cadence for m in records], [78, 80, None])
        self.assertEqual([m.speed for m in records], [4.256, 5, None])
        self.assertEqual(
            [m.event_type for m in messages if isinstance(m, EventMessage)],
            [EventType.START.value, EventType.STOP_ALL.value] * 2,
        )
        (session,) = [m for m in messages if isinstance(m, SessionMessage)]
        self.assertEqual(
            (session.total_timer_time, session.total_elapsed_time), (3, 10)
        )
        self.assertEqual((session.avg_cadence, session.max_cadence), (79, 80))
        self.assertEqual((session.avg_power, session.max_power), (92, 100))
        self.assertEqual((session.avg_heart_rate, session.max_heart_rate), (120, 120))
        with self.assertRaisesRegex(ValueError, "No samples"):
            fit_bytes([])

    def test_local_courses_skip_bad_files_and_deduplicate(self):
        def course(units, low, high):
            return (
                f"MINUTES {units}\n[COURSE DATA]\n0 {low}\n1 {low}\n"
                f"1 {high}\n2 {high}\n[END COURSE DATA]\n"
            )

        files = [
            {"name": "short.erg", "text": course("WATTS", 100, 200)},
            {"name": "test.MRC", "text": course("PERCENT", 50, 100)},
            {
                "name": "test.zwo",
                "text": '<workout_file><name>My ride</name><workout><SteadyState Duration="60" Power=".7"/></workout></workout_file>',
            },
            {"name": "wrong.erg", "text": course("PERCENT", 50, 100)},
            {"name": "bad.zwo", "text": "bad"},
            {"name": "huge.mrc", "text": "x" * 500001},
        ]
        result = local_files({"ftp": 200, "files": files})
        self.assertEqual(result["added"], 3)
        self.assertEqual(result["skipped"], ["wrong.erg", "bad.zwo", "huge.mrc"])
        erg, mrc, zwo = result["rows"]
        self.assertEqual(erg["blocks"], mrc["blocks"])
        self.assertEqual([b[2] for b in erg["blocks"]], [50, 100])
        self.assertEqual(zwo["name"], "My ride")
        self.assertEqual(local_files({"ftp": 200, "files": files})["added"], 0)
        local_files({"remove": zwo["id"]})
        self.assertEqual(local_files({})["rows"], [erg, mrc])
        with self.assertRaisesRegex(ValueError, "50 files"):
            local_files({"ftp": 200, "files": [files[0]] * 51})

    def test_workout_from_the_editor(self):
        row = {"id": "Local:" + "a" * 32, "source": "Local", "name": "Mine", "description": "", "blocks": [["Work", 600, 90, None]]}
        self.assertEqual(local_files({"save": {**row, "extra": 1}})["rows"], [row])
        self.assertEqual(local_files({})["rows"], [row])
        for wrong in ({"id": "Aero:1"}, {"blocks": []}, {"blocks": [["Work", 600, 0, None]]}, {"blocks": [["Work", 43200, 50, None]] * 2}):
            with self.assertRaisesRegex(ValueError, "can’t be saved"):
                local_files({"save": {**row, **wrong}})
        self.assertEqual(local_files({"remove": [row["id"], "Local:gone"]})["rows"], [])
