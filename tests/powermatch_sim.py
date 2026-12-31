"""Closed-loop PowerMatch simulation. Synthetic results only.

Models a trainer that regulates its own reading in ERG, a separate crank meter,
drivetrain loss and calibration error, 1 Hz Bluetooth reports with jitter, and
the 1 Hz workout heartbeat that calls PowerMatch.correct() from Trainer.control().
Reports how far the meter's reading stays from the workout target.

    python tests/powermatch_sim.py              # plain ERG vs this checkout
    python tests/powermatch_sim.py --ref main   # also compare a git revision
    python tests/powermatch_sim.py --bias proportional --workout trainer-check-15 --seeds 12

Only use --ref with trusted revisions. This runs their PowerMatch class.

Columns, in watts averaged over seeds:
  hold   duration-weighted absolute step bias after 15 s for steps of 30 s or more
  main   same after 6 s for the main set (all steps for Trainer Check 15)
  worst  largest step bias among those in main
  10s    rolling mean absolute error after 6 s, complete windows within a step
  chg/m  command changes per minute that were not workout target changes
"""

import argparse
import ast
import math
import random
import subprocess
import sys
from collections import deque
from inspect import signature
from itertools import pairwise
from multiprocessing import Pool
from pathlib import Path
from statistics import fmean, mean, median
from types import SimpleNamespace
from typing import ClassVar

ROOT = Path(__file__).resolve().parents[1]
DT = 0.05
FTP = 250

# eta: drivetrain efficiency from crank to trainer. loss: fixed loss in watts.
# ts/to: trainer scale and offset. ms: meter scale.
# cold: extra trainer watts at the start that fade over about ten minutes.
# wander: slow random change of the trainer offset, one standard deviation.
# gears: the same for a new offset on every step, as if the rider shifted.
BIASES = {
    "none": {"eta": 1.0, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.0},
    "proportional": {"eta": 0.975, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.01},
    "additive": {"eta": 1.0, "loss": 0, "ts": 1.0, "to": 10, "ms": 1.0},
    "additive-low": {"eta": 1.0, "loss": 0, "ts": 1.0, "to": -10, "ms": 1.0},
    "mixed": {"eta": 0.97, "loss": 4, "ts": 1.0, "to": 0, "ms": 0.99},
    "opposed": {"eta": 0.95, "loss": 0, "ts": 1.0, "to": 12, "ms": 1.0},
    "warming": {"eta": 0.98, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.0, "cold": 10},
    "warming-low": {"eta": 0.98, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.0, "cold": -10},
    "wander": {"eta": 0.97, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.0, "wander": 3},
    "gears": {"eta": 0.97, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.0, "gears": 3},
    "beyond-limit": {"eta": 1.0, "loss": 0, "ts": 1.0, "to": 0, "ms": 1.12},
}

CHECK_15 = [
    (60, 45),
    (60, 52),
    (60, 60),
    (60, 68),
    (120, 75),
    (60, 52),
    (30, 105),
    (30, 55),
    (30, 105),
    (30, 55),
    (30, 105),
    (30, 55),
    (120, 82),
    (60, 55),
    (60, 50),
    (60, 40),
]  # workouts/TEST-ERG-0015.zwo, percent of FTP

WORKOUTS = {
    "steady": [(300, 150), (1500, 200), (300, 130)],
    "5x5": [(600, 160), *[(300, 260), (180, 150)] * 5, (300, 130)],
    "30/30": [(600, 160), *[(30, 300), (30, 150)] * 10, (300, 130)],
    "build": [
        *[(180, w) for w in (120, 150, 180, 210, 240, 270, 130)],
        *[(120, 250), (120, 220)] * 3,
        (180, 120),
    ],
    # The sprints lie far above every hold the controller can learn from.
    "sprints": [
        *[(180, 110), (180, 130), (180, 150)],
        *[(30, 330), (150, 120)] * 6,
        (180, 110),
    ],
    "ramp": [(600, 160), *[(15, 150 + 10 * i) for i in range(21)], (300, 130)],
    "trainer-check-15": [(s, round(FTP * p / 100)) for s, p in CHECK_15],
}
# Seconds where the rider stops pedaling for a drink while the target stays.
COASTS = {"steady": range(1200, 1204)}


def class_source(text):
    tree = ast.parse(text)
    node = next(
        n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "PowerMatch"
    )
    return ast.get_source_segment(text, node)


class PlainErg:
    phase = "off"

    def __init__(self, *profile):
        pass

    def correct(self, target, *args, **kwargs):
        return target


def build(source):
    if source is None:
        return PlainErg
    scope = {"median": median, "mean": mean, "ClassVar": ClassVar}
    exec(source, scope)  # noqa: S102 - explicit trusted local Git revisions only
    return scope["PowerMatch"]


class Stream:
    """A sensor reporting a windowed average at a jittered, slightly drifting rate."""

    def __init__(self, rng, period, window):
        self.rng = rng
        self.period = period * (1 + rng.uniform(-0.003, 0.003))
        self.next = rng.uniform(0, period)
        self.window = window
        self.history = []
        self.inbox = []
        self.value = self.stamp = None
        self.buffer = None

    def tick(self, t, value):
        self.history.append((t, value))
        while t - self.history[0][0] > max(self.window, DT):
            self.history.pop(0)
        if t >= self.next:
            reading = fmean(v for _, v in self.history)
            self.inbox.append((t + self.rng.uniform(0.03, 0.12), reading))
            self.next += self.period + self.rng.gauss(0, 0.03)
        while self.inbox and self.inbox[0][0] <= t:
            self.stamp, self.value = self.inbox.pop(0)
            if self.buffer is not None:
                self.buffer.add(self.stamp, max(0, round(self.value)))


def noise(rng, value, tau, sigma):
    decay = math.exp(-DT / tau)
    return value * decay + sigma * math.sqrt(1 - decay * decay) * rng.gauss(0, 1)


def rolling_errors(measured, start, stop, watts, skip):
    """Complete rolling means only, never across a coast or step boundary."""
    window = deque(maxlen=10)
    for i in range(start + 6, stop):
        if i in skip:
            window.clear()
            continue
        window.append(measured[i])
        if len(window) == 10:
            yield abs(fmean(window) - watts)


def ride(job):
    source, bias, workout, seed, pause, aligned, *profile = job
    PowerMatch = build(source)
    rng = random.Random(seed)
    b = BIASES[bias]
    plan = WORKOUTS[workout]
    targets = [watts for seconds, watts in plan for _ in range(seconds)]
    match = PowerMatch(*profile)
    # A separate generator keeps the other noise identical across biases.
    slow, offset = random.Random(f"wander {seed}"), 0.0
    gears = random.Random(f"gears {seed}")
    shift = []
    for seconds, _ in plan:
        shift += [gears.gauss(0, b.get("gears", 0))] * seconds
    trainer = Stream(rng, 1.0, 3.0)  # FTMS at 1 Hz with 3 s ERG smoothing
    meter = Stream(rng, 1.0, 0.7)  # Cycling Power at 1 Hz, about one revolution
    # For controllers with the 0.4.9 API, exercise the actual timing path
    # without constructing any Bluetooth, ANT+ or connected trainer objects.
    buffered = aligned and "aligned" in signature(match.correct).parameters
    if buffered:
        if str(ROOT) not in sys.path:
            sys.path.insert(0, str(ROOT))
        from sensors import PowerBuffer
        from trainer import Trainer

        trainer.buffer, meter.buffer = PowerBuffer(), PowerBuffer()
        fixture = SimpleNamespace(
            route={"watts": "power"},
            samples={},
            power_buffers={"trainer": trainer.buffer, "power": meter.buffer},
        )
    rider = cadence = wheel = 0.0
    command, pending, commands = None, [], []
    meter_sum = [0.0] * len(targets)
    meter_n = [0] * len(targets)
    pause_at = 1200 if pause else None
    next_beat = rng.uniform(0, 1)
    t, second = 0.0, 0
    while second < len(targets):
        t += DT
        coasting = second in COASTS.get(workout, ())
        offset = noise(slow, offset, 120, b.get("wander", 0))
        extra = b["to"] + shift[second] + offset + b.get("cold", 0) * math.exp(-t / 200)
        # The trainer's ERG loop holds its own reading at the command.
        goal = 0.0 if coasting or not command else max(0.0, (command - extra) / b["ts"])
        wheel += (goal - wheel) * (1 - math.exp(-DT / 1.2))
        rider = noise(rng, rider, 3, 0.025)
        actual = max(0.0, wheel * (1 + rider)) if goal else wheel * 0.2
        crank = (actual + (b["loss"] if actual > 5 else 0)) / b["eta"]
        trainer.tick(
            t, actual * b["ts"] + (extra if actual > 5 else 0) + rng.gauss(0, 2)
        )
        meter.tick(t, crank * b["ms"] * (1 + rng.gauss(0, 0.02)))
        cadence = noise(rng, cadence, 5, 1.5)
        meter_sum[second] += crank * b["ms"]
        meter_n[second] += 1
        while pending and pending[0][0] <= t:
            command = pending.pop(0)[1]
        if t < next_beat:
            continue
        next_beat += 1 + rng.gauss(0, 0.02)
        if pause_at == second:
            # Pause for Quick settings: Trainer.stop(), then Play.
            if hasattr(match, "pause"):
                match.pause()
            else:
                match = PowerMatch(*profile)
            pause_at = None
        target = targets[second]
        out = target
        if trainer.value is not None and meter.value is not None:
            rpm = round(0 if coasting else 88 + cadence)
            if buffered:
                fixture.match = match
                fixture.samples = {
                    "watts": (trainer.value, trainer.stamp),
                    "power.watts": (meter.value, meter.stamp),
                }
                state = {
                    "watts": max(0, round(meter.value)),
                    "raw": {
                        "trainer": {"watts": max(0, round(trainer.value))},
                        "power": {"rpm": rpm},
                    },
                }
                out = Trainer.matched_target(fixture, target, state, t)
            else:
                out = match.correct(
                    target,
                    round(trainer.value),
                    round(meter.value),
                    t,
                    stamps=(trainer.stamp, meter.stamp),
                    cadence=rpm,
                )
        pending.append((t + 0.1, out))
        commands.append((target, out))
        second += 1

    measured = [meter_sum[i] / meter_n[i] for i in range(len(targets))]
    skip = {i + j for i in COASTS.get(workout, ()) for j in range(16)}
    hold, main, rolling = [], [], []
    start = 0
    for k, (seconds, watts) in enumerate(plan):
        segment = [measured[i] for i in range(start, start + seconds) if i not in skip]
        start += seconds
        if seconds >= 30:
            errors = [m - watts for m in segment[15:]]
            hold.append((abs(mean(errors)), len(errors)))
        if workout == "trainer-check-15" or 0 < k < len(plan) - 1:
            errors = [m - watts for m in segment[6:]]
            main.append((abs(mean(errors)), len(errors)))
            rolling.extend(
                rolling_errors(measured, start - seconds, start, watts, skip)
            )
    changes = sum(
        1 for (t0, c0), (t1, c1) in pairwise(commands) if t0 == t1 and c0 != c1
    )

    def weighted(rows):
        return sum(e * n for e, n in rows) / sum(n for _, n in rows)

    return (
        weighted(hold),
        weighted(main),
        max(e for e, _ in main),
        fmean(rolling) if rolling else None,
        changes * 60 / len(targets),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument(
        "--ref", action="append", default=[], help="trusted git revision (repeatable)"
    )
    parser.add_argument(
        "--aligned",
        action="store_true",
        help="apply checkout timing buffers to controllers that support aligned pairs",
    )
    parser.add_argument("--bias", choices=BIASES, action="append")
    parser.add_argument("--workout", choices=WORKOUTS, action="append")
    parser.add_argument(
        "--profile", choices=("smooth", "balanced", "responsive"), help="response setting"
    )
    parser.add_argument("--seeds", type=int, default=8)
    parser.add_argument("--jobs", type=int, default=4)
    args = parser.parse_args()
    if args.seeds < 1 or args.jobs < 1:
        parser.error("--seeds and --jobs must be positive")
    variants = {"ERG": None}
    for ref in args.ref:
        text = subprocess.run(
            ["git", "show", "--end-of-options", f"{ref}:sensors.py"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        variants[ref] = class_source(text)
    variants["checkout"] = class_source((ROOT / "sensors.py").read_text())

    cases = [
        (bias, workout, pause)
        for bias in args.bias or BIASES
        for workout in args.workout or WORKOUTS
        for pause in ((False, True) if workout == "5x5" else (False,))
    ]
    print(
        "bias           workout                    model       hold    main   worst     10s     chg/m"
    )
    # Revisions before 0.4.9 have no response settings.
    profile = (args.profile,) if args.profile else ()
    pool = Pool(args.jobs) if args.jobs > 1 else None
    try:
        for bias, workout, pause in cases:
            label = workout + (" +pause" if pause else "")
            for name, source in variants.items():
                jobs = [
                    (source, bias, workout, seed, pause, args.aligned, *profile)
                    for seed in range(args.seeds)
                ]
                runs = list(pool.map(ride, jobs) if pool else map(ride, jobs))
                row = f"{bias:<15}{label:<19}{name:>13}"
                for i, width in enumerate((8, 8, 8, 8, 10)):
                    row += (
                        f"{mean(r[i] for r in runs):{width}.2f}"
                        if runs[0][i] is not None
                        else "—".rjust(width)
                    )
                print(row, flush=True)
    finally:
        if pool:
            pool.close()
            pool.join()


if __name__ == "__main__":
    sys.exit(main())
