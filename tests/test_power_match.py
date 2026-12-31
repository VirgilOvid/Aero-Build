"""Synthetic trainer dynamics and time-stamped streams. No physical devices."""

import unittest
from itertools import pairwise
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from sensors import PowerBuffer, PowerMatch
from trainer import Trainer


class PowerTiming(unittest.TestCase):
    def test_uneven_notifications_include_intermediate_values(self):
        b = PowerBuffer()
        for t, watts in [(0, 100), (0.25, 300), (0.75, 100), (1, 0)]:
            b.add(t, watts)
        self.assertEqual(b.average(0, 1), 125)
        self.assertEqual(b.average(0.125, 0.625), 150)
        self.assertEqual(b.frame(0, 1)["events"], [[-750, 300], [-250, 100], [0, 0]])
        self.assertEqual(b.frame(1, 1.4), {"mean": 0, "events": []})
        self.assertIsNone(b.average(-1, 0))
        b.add(4, 200)
        self.assertIsNone(b.average(3, 4))
        self.assertIsNone(b.average(4, 6))
        b.add(15, 300)
        self.assertEqual(len(b.points), 1)

    def test_time_alignment_clips_newer_stream_at_older_endpoint(self):
        t = Trainer()
        t.configure({"mode": "match", "watts": "powerB"})
        with patch("trainer.time.monotonic") as clock:
            for instant, role, watts in [
                (0, "trainer", 150),
                (0, "powerB", 150),
                (0.5, "powerB", 120),
                (1, "trainer", 190),
                (1.5, "powerB", 240),
                (1.5, "power", 500),
            ]:
                clock.return_value = instant
                t.store(role, {"watts": watts})
        state = {
            "watts": 240,
            "raw": {"trainer": {"watts": 190}, "powerB": {"watts": 240}},
        }
        with patch.object(t.match, "correct", return_value=190) as mock:
            t.matched_target(190, state, 1.5)
            self.assertEqual(mock.call_args.args, (190, 190, 180, 1.5))
            self.assertTrue(mock.call_args.kwargs["aligned"])
        t.clear_samples("powerB")
        self.assertNotIn("powerB", t.power_buffers)
        self.assertIn("power", t.power_buffers)


class Response(unittest.TestCase):
    def test_closed_loop_converges_with_delayed_trainer_both_directions(self):
        for gap in [-20, 20]:
            elapsed = []
            for profile in ["smooth", "balanced", "responsive"]:
                m = PowerMatch(profile)
                value = 250
                power = 250
                corrections = []
                for i in range(100):
                    power += (value - power) * 0.55
                    new = m.correct(250, power, power - gap, i, cadence=90)
                    if new != value:
                        corrections.append(i)
                        self.assertLessEqual(abs(new - value), m.step)
                        self.assertGreater((new - value) * gap, 0)
                    self.assertLessEqual(abs(new - 250), 20)
                    value = new
                self.assertLessEqual(abs(value - gap - 250), 4)
                self.assertTrue(
                    all(b - a >= m.period for a, b in pairwise(corrections))
                )
                elapsed.append(corrections[-1])
            self.assertGreater(elapsed[0], elapsed[1])
            self.assertGreater(elapsed[1], elapsed[2])

    def test_ratio_survives_rounding_but_expires_during_inactivity(self):
        m = PowerMatch()
        v = 200
        for t in range(35):
            v = m.correct(200, v, v - 10, t, cadence=90)
        self.assertEqual(v, 208)
        for t, target in enumerate([220, 300, 115, 55, 180, 91, 200], 35):
            self.assertEqual(
                m.correct(target, v, v - 10, t), target + round(target * 0.04)
            )
        m.pause()
        self.assertEqual(m.correct(220, 220, 210, 172), 220)
        self.assertEqual(m.ratio, 0)
        self.assertIsNone(m.learned)

    def rides(self, match, gap, plan, now=0):
        """Hold each target. The trainer reads gap(watts) more than the meter."""
        for target, seconds in plan:
            v = target
            for _ in range(seconds):
                v = match.correct(target, v, v - gap(v), now, cadence=90)
                now += 1
        return now

    def test_two_holds_separate_a_fixed_difference_from_a_proportional_one(self):
        for gap, expected in [
            (lambda w: 10, 310),
            (lambda w: -10, 290),
            (lambda w: w * 0.04, 312),
            (lambda w: 4 + w * 0.02, 310),
        ]:
            m = PowerMatch()
            now = self.rides(m, gap, [(150, 60)])
            # One hold cannot tell them apart.
            self.assertIsNone(m.fit(300, now))
            now = self.rides(m, gap, [(260, 60)], now)
            self.assertAlmostEqual(m.correct(300, 300, 300, now), expected, delta=1)

    def test_close_or_old_holds_leave_the_correction_proportional(self):
        m = PowerMatch()
        now = self.rides(m, lambda w: 10, [(200, 60), (208, 60)])
        self.assertEqual(len(m.holds), 2)
        self.assertAlmostEqual(m.fit(300, now), 10 * 300 / 204, delta=0.5)
        m = PowerMatch()
        plan = [(150, 60), (260, 60), (150, 60), (260, 60)]
        now = self.rides(m, lambda w: 10, plan)
        for wait in (0, 360):
            now = self.rides(m, lambda w: 10, [(260, wait)], now)
            self.assertEqual(m.fit(270, now) is None, wait > 0)
            # Nudging the target must not bring back an older, larger ratio.
            before = m.offset
            self.assertAlmostEqual(m.correct(270, 270, 270, now), 270 + before, delta=1)
            now += 1

    def test_fitted_correction_stays_bounded_and_expires(self):
        m = PowerMatch()
        now = self.rides(m, lambda w: w * 0.2 - 20, [(140, 60), (220, 90)])
        self.assertEqual(len(m.holds), 2)
        self.assertGreater(m.fit(400, now), 40)
        self.assertEqual(m.correct(400, 400, 400, now), 420)
        self.assertGreaterEqual(m.correct(60, 60, 60, now + 1), 55)
        self.assertEqual(m.correct(300, 300, 300, now + 130), 300)
        self.assertEqual(m.holds, [])

    def test_opposite_bias_relearns_after_settling(self):
        m = PowerMatch()
        v = 200
        for t in range(35):
            v = m.correct(200, v, v - 10, t, cadence=90)
        for t in range(35, 110):
            v = m.correct(220, v, v + 10, t, cadence=90)
            if t < 44:
                self.assertEqual(v, 229)
        self.assertLessEqual(abs(v - 210), 4)

    def test_missing_coverage_unsettled_trainer_and_changes_in_cadence(self):
        for profile in PowerMatch.profiles:
            for case in ["gap", "trainer", "cadence", "stale", "burst"]:
                m = PowerMatch(profile)
                for i in range(50):
                    v = 230 if case == "trainer" else 200
                    result = m.correct(
                        200,
                        v,
                        v - (20 if case != "burst" or i in [15, 16, 17] else 0),
                        i,
                        aligned=case != "gap",
                        stamps=(i - 2, i - 2) if case == "stale" else None,
                        cadence=90 + int(case == "cadence" and i % 2) * 7,
                    )
                    self.assertEqual(result, 200, (profile, case, i))

    def test_noisy_but_repeatable_five_second_bias(self):
        for bias in (0, 12, -12):
            m = PowerMatch()
            value = 200
            for i in range(80):
                meter = value - bias + [25, -25, 25, -25, 0][i % 5]
                value = m.correct(200, value, meter, i, cadence=90)
                if i < 19 or not bias:
                    self.assertEqual(value, 200)
            self.assertLessEqual(abs(value - 200 - bias), 3)

    def test_no_resistance_above_protocol_limit(self):
        for target in [1, 1999, 2000]:
            m = PowerMatch("responsive")
            for t in range(40):
                v = m.correct(target, target, max(0, target - 40), t)
                self.assertTrue(1 <= v <= 2000)


class SimulatedRide(unittest.IsolatedAsyncioTestCase):
    async def test_profile_buffering_and_stop(self):
        t = Trainer()
        t.command = AsyncMock()
        for k in ["trainer", "power", "powerB"]:
            t.clients[k] = SimpleNamespace(address=k, is_connected=True)
        with self.assertRaises(ValueError):
            t.configure({"sensitivity": "unbounded"})
        t.configure({"mode": "match", "watts": "powerB", "sensitivity": "responsive"})
        with patch("trainer.time", monotonic=lambda: clock):
            v = 200
            for clock in range(40):
                t.store("trainer", {"watts": v})
                t.store("power", {"watts": 500})
                t.store("powerB", {"watts": v - 12, "rpm": 91})
                frame = await t.control("test", 200, start=clock == 0)
                if clock == 0:
                    self.assertIsNone(frame)
                else:
                    self.assertEqual(frame["powerB"]["mean"], v - 12)
                    self.assertEqual(frame["power"]["events"], [[0, 500]])
                v = t.target
            self.assertGreater(v, 208)
            self.assertIsNotNone(t.match.learned)
            with self.assertRaises(ValueError):
                t.configure({"sensitivity": "smooth"})
            await t.control("test", None)
            self.assertIsNotNone(t.match.learned)
            self.assertEqual(t.match.window, [])
            self.assertIsNone(t.status()["matchPair"])
            self.assertEqual(t.match.step, 3)
            self.assertIsNone(t.frame_start)
            self.assertIsNone(await t.control("test", 200, start=True))
            self.assertEqual(t.target, v)
            await t.control("test", None)
            await t.control("next ride", 200, start=True)
            self.assertEqual(t.target, 200)
            await t.control("next ride", None)

    async def test_same_device_reconnect_and_source_isolation(self):
        for change in (
            "reconnect",
            "trainer",
            "power",
            "slot",
            "mode",
            "profile",
            "belt",
        ):
            with self.subTest(change=change):
                t = Trainer()
                t.command = AsyncMock()
                for k in ("trainer", "power", "powerB"):
                    t.clients[k] = SimpleNamespace(
                        address="private-" + k, is_connected=True
                    )
                    t.store(k, {"watts": 200})
                t.configure({"mode": "match", "watts": "power"})
                await t.control("ride", 200, start=True)
                t.match.ratio = -0.05
                await t.control("ride", None)
                if change in ("trainer", "power", "reconnect"):
                    k = "power" if change == "reconnect" else change
                    t.clear_samples(k)
                    address = (
                        "private-power" if change == "reconnect" else "replacement"
                    )
                    t.clients[k] = SimpleNamespace(address=address, is_connected=True)
                    t.store(k, {"watts": 200})
                elif change == "slot":
                    t.configure({"watts": "powerB"})
                elif change == "mode":
                    t.configure({"mode": "erg"})
                    t.configure({"mode": "match"})
                elif change == "profile":
                    t.configure({"sensitivity": "smooth"})
                else:
                    t.configure({"hr": "belt"})
                await t.control("ride", 200, start=True)
                self.assertEqual(
                    t.target, 190 if change in ("reconnect", "belt") else 200
                )
                self.assertIsNone(t.status()["matchPair"])
                await t.control("ride", None)

    async def test_failure_clears_carry_and_late_heartbeat_cannot_resume(self):
        for failure in ("signal", "release", "watchdog"):
            with self.subTest(failure=failure):
                t = Trainer()
                t.command = AsyncMock()
                for k in ("trainer", "power"):
                    t.clients[k] = SimpleNamespace(address=k, is_connected=True)
                    t.store(k, {"watts": 200})
                t.configure({"mode": "match"})
                await t.control("ride", 200, start=True)
                t.match.ratio = 0.05
                if failure == "signal":
                    t.clients["power"].is_connected = False
                elif failure == "release":
                    t.command.side_effect = ValueError("release failed")
                else:
                    t.last -= 5
                with self.assertRaises(ValueError):
                    await t.control("ride", None if failure == "release" else 200)
                self.assertIsNone(t.owner)
                self.assertIsNone(t.match_context)
                self.assertEqual(t.match.ratio, 0)
                t.clients["power"].is_connected = True
                t.command.side_effect = None
                with self.assertRaisesRegex(ValueError, "Play"):
                    await t.control("ride", 200)
                await t.control("ride", 200, start=True)
                self.assertEqual(t.target, 200)
                await t.control("ride", None)


class Simulator(unittest.TestCase):
    def test_rolling_error_excludes_transition_short_steps_and_coasts(self):
        from tests.powermatch_sim import rolling_errors

        watts = [500] * 6 + [210] * 10 + [0] + [195] * 10
        self.assertEqual(list(rolling_errors(watts, 0, 15, 200, set())), [])
        self.assertEqual(list(rolling_errors(watts, 0, 27, 200, {16})), [10, 5])

    def test_buffered_checkout_simulation_is_reproducible(self):
        from tests.powermatch_sim import ROOT, class_source, ride

        source = class_source((ROOT / "sensors.py").read_text(encoding="utf-8"))
        job = (source, "proportional", "trainer-check-15", 0, False, True)
        result = ride(job)
        self.assertEqual(result, ride(job))
        plain = ride((None, *job[1:]))
        self.assertLess(result[1], plain[1])
        self.assertLess(result[2], plain[2])
        self.assertLess(result[3], plain[3])
        self.assertEqual(plain[4], 0)
