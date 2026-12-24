import struct
import sys
import time
from collections import deque
from statistics import mean, median
from typing import ClassVar

from bleak import BLEDevice
from bleak.exc import BleakError
from bleak.uuids import normalize_uuid_16 as uuid

from inputs import ZAP, ZWIFT_RIDE_SVC

# First slot retains the original preference and diagnostic keys.
METER_ROLES = ("power", "powerB", "powerC")


def sensor_profile(role):
    return "power" if role in METER_ROLES else role


POWER = uuid(0x2A63)
CSC = uuid(0x2A5B)
ROLES = {
    uuid(0x1826): "trainer",
    uuid(0x1818): "power",
    uuid(0x180D): "belt",
    uuid(0x1816): "combined",
    ZAP: "play",
    ZWIFT_RIDE_SVC: "play",
}


async def known():
    if sys.platform.startswith("linux"):
        # Bleak 3.1 BlueZ manager retains connected devices even after adverts stop.
        from bleak.backends.bluezdbus.manager import get_global_bluez_manager

        manager = await get_global_bluez_manager()
        for path, p in manager._iter_device_props():
            if (
                p.get("Paired")
                or p.get("Connected")
                or set(p.get("UUIDs", [])) & ROLES.keys()
            ):
                yield (
                    BLEDevice(p["Address"], p.get("Name"), {"path": path, "props": p}),
                    p.get("UUIDs", []),
                    "OS connected"
                    if p.get("Connected")
                    else "Paired"
                    if p.get("Paired")
                    else "Remembered",
                )
    elif sys.platform == "win32":
        from winrt.windows.devices.bluetooth import BluetoothLEDevice
        from winrt.windows.devices.enumeration import DeviceInformation

        selector = BluetoothLEDevice.get_device_selector_from_pairing_state(True)
        for info in await DeviceInformation.find_all_async_aqs_filter(selector):
            addr = info.id[-17:].upper()
            if addr.count(":") == 5:
                yield BLEDevice(addr, info.name, {}), [], "Paired"


def rotates(address):
    """Watches change this kind of address again and again (resolvable private)."""
    return address.count(":") == 5 and int(address[:2], 16) >> 6 == 1


class Asleep(BleakError):
    """Nothing was heard of the sensor, so its setup never began."""


class Revolutions:
    def __init__(self):
        self.previous = {}

    def parse(self, data, power, wheel):
        result = {}
        if power:
            flags, watts = struct.unpack_from("<Hh", data)
            result["watts"] = max(0, watts)
            i = 4 + int(bool(flags & 1)) + 2 * int(bool(flags & 4))
            flags = (flags >> 4) & 3
        else:
            flags = data[0]
            i = 1
        for bit, key, size, ticks in [
            (1, "kph", 4, 2048 if power else 1024),
            (2, "rpm", 2, 1024),
        ]:
            if not flags & bit:
                continue
            turns = int.from_bytes(data[i : i + size], "little")
            (event,) = struct.unpack_from("<H", data, i + size)
            i += size + 2
            now = time.monotonic()
            last = self.previous.get(key)
            if last and now - last[2] < 60:
                delta = (event - last[1]) & 65535
                change = (turns - last[0]) % (1 << (size * 8))
                if not delta or not change:
                    if now - last[2] >= 3:
                        result[key] = 0
                    continue
                rate = change * ticks / delta * (60 if bit == 2 else wheel * 3.6)
                if rate <= (260 if bit == 2 else 160):
                    result[key] = round(rate, 1) if bit == 1 else round(rate)
            self.previous[key] = (turns, event, now)
        return result


class PowerBuffer:
    """Power at monotonic receipt times, independent of the UI heartbeat."""

    def __init__(self):
        self.points = deque(maxlen=256)

    def add(self, stamp, watts):
        while self.points and stamp - self.points[0][0] > 8:
            self.points.popleft()
        self.points.append((stamp, watts))

    def average(self, start, end):
        # A notification represents the period since the previous one.
        # Clip at both boundaries. Hold only a short unfinished tail.
        if not self.points or end <= start or self.points[0][0] > start:
            return None
        previous = self.points[0][0]
        total = 0
        for stamp, watts in self.points:
            if stamp > start:
                if stamp - previous > 1.8:
                    return None
                total += (min(end, stamp) - max(start, previous)) * watts
                if stamp >= end:
                    return total / (end - start)
            previous = stamp
        if end - previous > 1.8:
            return None
        return (total + (end - max(start, previous)) * self.points[-1][1]) / (
            end - start
        )

    def frame(self, start, end):
        value = self.average(start, end)
        return {
            "mean": None if value is None else round(value, 1),
            "events": [
                [round((t - end) * 1000), w] for t, w in self.points if start < t <= end
            ],
        }


class PowerMatch:
    """Adjust the ERG setpoint. Only repeated, settled discrepancies qualify."""

    # Seconds to settle, fast observations, slow horizon, review spacing, max step.
    profiles: ClassVar = {
        "smooth": (7, 5, 25, 5, 1),
        "balanced": (5, 5, 20, 4, 2),
        "responsive": (4, 4, 15, 3, 3),
    }
    # Seconds a hold can shape the correction, and how strongly the fit prefers
    # a proportional difference (watts squared of spread between the holds).
    memory, prior = 300, 2000

    def __init__(self, profile="balanced"):
        self.delay, self.fast, self.horizon, self.period, self.step = self.profiles[
            profile
        ]
        self.ratio = 0.0
        self.last_active = None
        self.learned = None
        self.holds = []
        self.pause()

    def pause(self):
        """Release segment state. The trainer scopes the ratio to one ride and pair."""
        self.plan = self.previous = self.cadence = None
        self.offset = 0
        self.window = []
        self.settle = self.review = 0
        self.phase = "settling"

    @staticmethod
    def bounded(target, value):
        limit = min(20, round(target * 0.08))
        return max(-limit, min(limit, 2000 - target, value))

    def note(self, target, bias, now):
        """Keep a verified difference. The newest replaces others near its target."""
        self.learned = (target, bias, now)
        self.holds = [
            h
            for h in self.holds
            if abs(h[0] - target) > target * 0.03 and now - h[2] < self.memory
        ]
        self.holds.append(self.learned)

    def fit(self, target, now):
        """The difference to expect at a new target, or None from one hold.

        One hold cannot tell a fixed difference from a proportional one. Holds
        at different targets can. Fit a line through them, pulled towards a
        proportional difference until they lie tens of watts apart. Older holds
        count for less, because the difference drifts as a trainer warms up.
        """
        weight = watts = bias = 0.0
        rows = [(1 - (now - t) / self.memory, p, b) for p, b, t in self.holds]
        rows = [row for row in rows if row[0] > 0]
        if len(rows) < 2:
            return None
        for w, p, b in rows:
            weight += w
            watts += w * p
            bias += w * b
        watts /= weight
        bias /= weight
        spread = self.prior
        slope = self.prior * bias / watts
        for w, p, b in rows:
            spread += w * (p - watts) * (p - watts)
            slope += w * (p - watts) * (b - bias)
        return bias + slope / spread * (target - watts)

    def hold(self):
        self.phase = "holding"
        return self.plan + self.offset

    def correct(
        self, target, trainer, meter, now, *, stamps=None, cadence=None, aligned=True
    ):
        if self.last_active is not None and now - self.last_active > 120:
            self.ratio = 0.0
            self.holds = []
            self.learned = self.last_active = None
            self.pause()
        coasting = min(trainer, meter) < 30
        if not coasting:
            self.last_active = now
        if target != self.plan:
            self.pause()
            self.plan = target
            # Scale the last correction to the target, or replace it with the
            # fit. Without a correction there is nothing to carry.
            fit = self.fit(target, now)
            if self.ratio and fit is not None:
                self.ratio = self.bounded(target, fit) / target
            self.offset = self.bounded(target, round(self.ratio * target))
            self.settle = self.review = now + self.delay
            return target + self.offset
        if coasting:
            self.window.clear()
            self.previous = self.cadence = None
            self.settle = now + self.delay
            self.phase = "settling"
            return target + self.offset

        times = stamps or (now, now)
        if (
            not aligned
            or now - min(times) > 1.8
            or abs(times[0] - times[1]) > 1.2
            or (self.previous and any(a <= b for a, b in zip(times, self.previous)))
        ):
            return self.hold()

        self.previous = times
        jump = (
            cadence is not None
            and self.cadence is not None
            and abs(cadence - self.cadence) > 8
        )
        self.cadence = cadence
        if jump or (cadence is not None and cadence < 40):
            self.settle = now + 5
            self.window.clear()
        if now < self.settle:
            self.phase = "settling"
            return target + self.offset

        if self.window and now - self.window[-1][0] > 2.5:
            self.window.clear()
        self.window = [p for p in self.window if now - p[0] < self.horizon]
        self.window.append(
            (now, trainer - meter, trainer - target - self.offset, cadence)
        )
        self.phase = "sampling"
        if now < self.review or len(self.window) < self.fast:
            return target + self.offset

        recent = self.window[-self.fast :]
        rpm = [p[3] for p in recent if p[3] is not None]
        if now - recent[0][0] > self.fast + 0.5:
            return self.hold()
        if (rpm and max(rpm) - min(rpm) > 5) or any(
            abs(p[2]) > max(12, target * 0.08) for p in recent
        ):
            return self.hold()

        # Fast path requires consistent evidence on every sample. A previously
        # verified offset may lower the threshold, never bypass verification.
        deadband = max(2, target * 0.015)
        fast = [p[1] for p in recent]
        bias = mean(fast)
        known = False
        if self.learned:
            plan, estimate, when = self.learned
            known = (
                now - when <= 120
                and abs(plan - target) <= plan * 0.3
                and abs(estimate - bias) <= max(3, target * 0.02)
            )
        threshold = deadband if known else max(14, target * 0.07)
        direction = 1 if bias > self.offset else -1
        quick = (
            now - recent[0][0] >= self.fast - 1.5
            and max(fast) - min(fast) <= max(8, target * 0.05)
            and all((v - self.offset) * direction > threshold for v in fast)
        )
        if not quick:
            if len(self.window) < 12 or now - self.window[0][0] < 11:
                return target + self.offset
            # Clip isolated spikes around the median before comparing halves.
            errors = [p[1] for p in self.window]
            center = median(errors)
            spread = max(9, target * 0.065)
            if sum(abs(v - center) <= spread for v in errors) * 3 < len(errors) * 2:
                # Uneven pedal strokes can mask a persistent bias. Require three
                # independent five-sample averages to agree before adjusting.
                if (
                    len(errors) < 15
                    or mean(abs(v - center) for v in errors) > target * 0.15
                ):
                    return self.hold()
                tail = errors[-15:]
                checks = [mean(tail[i : i + 5]) for i in (0, 5, 10)]
                if max(checks) - min(checks) > spread:
                    return self.hold()
                bias = mean(checks)
            else:
                clipped = [
                    max(center - spread, min(center + spread, v)) for v in errors
                ]
                mid = len(clipped) // 2
                checks = [mean(clipped[:mid]), mean(clipped[mid:]), mean(fast)]
                bias = mean(clipped)
            if abs(bias - self.offset) <= deadband:
                if all(abs(v - bias) <= deadband for v in checks):
                    self.note(target, bias, now)
                self.phase = "steady"
                return target + self.offset
            direction = 1 if bias > self.offset else -1
            if any((v - self.offset) * direction <= deadband for v in checks):
                return self.hold()

        if abs(bias) > max(40, target * 0.22):
            return self.hold()
        if (
            len(self.window) >= 12
            and abs(median(p[1] for p in self.window) - bias) <= deadband
        ):
            self.note(target, bias, now)
        self.review = now + self.period
        step = max(-self.step, min(self.step, round((bias - self.offset) * 0.5)))
        offset = self.bounded(target, self.offset + step)
        self.phase = "adjusting" if offset != self.offset else "holding"
        if offset != self.offset:
            # Only a real adjustment updates the ratio. Repeated rounding at
            # short targets must not accumulate error across a ramp.
            self.ratio = offset / target
        self.offset = offset
        return target + offset
