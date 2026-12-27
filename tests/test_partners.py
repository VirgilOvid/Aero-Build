import unittest
from unittest.mock import patch
from partners import normalize, partner


class PartnerTest(unittest.IsolatedAsyncioTestCase):
    def test_completed_only(self):
        ride = dict(id=42, starts="2026-12-01T10:00:00Z", workout_type_id=61, minutes=90)
        self.assertIsNone(normalize("Wahoo", ride))
        ride["workout_summary"] = {"duration_active_accum": "3600.00", "power_avg": "212.5"}
        self.assertEqual(normalize("Wahoo", ride)["seconds"], 3600)
        self.assertIsNone(normalize("Wahoo", dict(ride, workout_type_id=1)))

    def test_trainingpeaks(self):
        ride = dict(Id=3, WorkoutType="Bike", StartTime="2026-11-01T09:00:00Z", TotalTime=1.5)
        self.assertEqual(normalize("TrainingPeaks", ride)["seconds"], 5400)
        self.assertIsNone(normalize("TrainingPeaks", dict(ride, TotalTime=None)))

    async def test_disconnected(self):
        with patch.dict("os.environ", {}, clear=True):
            for p in ("Wahoo", "TrainingPeaks"):
                self.assertFalse((await partner(dict(provider=p, action="status"), ""))["configured"])
                with self.assertRaises(ValueError):
                    await partner(dict(provider=p, action="read"), "")
