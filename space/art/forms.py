"""Draws the ships that grew along one of their two paths (space/refits.mjs):
forms-<ship>.png has a column for each form, and three rows: the ship, the same with its
other flames, and the part of the ship that each pixel belongs to.

    python space/art/forms.py [ship ...]        (needs numpy and Pillow)

The parts are those of rules.mjs. 6 is the hull, and 7 is what only this form has.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from solid import PICTURE, Scene, ball, box, hoop, lathe, pill, plate, tube, turn

HERE = Path(__file__).parent
WIDTH, HEIGHT = PICTURE
ENGINE, TANKS, POWER, HABITAT, SHIELD, COMMS, HULL, OWN = range(8)
MARKS = (2, 3, 4)


# ---------------------------------------------------------------- What is on them --
def around(p):
    return np.degrees(np.arctan2(p[0], p[2])) % 360


def panels(step=11, sides=8, more="white"):
    """Fine lines between the plates of a turned hull."""

    def detail(p, normal, names):
        radius = np.hypot(p[0], p[2])
        between = np.abs((around(p) / 360 * sides + 0.5) % 1 - 0.5) * 2 * np.pi * radius / sides
        lines = (np.abs((p[1] + step / 2) % step - step / 2) < 0.5) | (between < 0.45)
        names[lines & (names == more)] = more + "-"

    return detail


def grid(step, more, line, flat=True):
    """Lines on a flat plate, both ways."""

    def detail(p, normal, names):
        lines = (np.abs((p[0] + step / 2) % step - step / 2) < 0.55) | (np.abs((p[1] + step / 2) % step - step / 2) < 0.55)
        names[lines & (names == more)] = line

    return detail


def windows(low, high, sides, size=0.5, light="glass"):
    """A row of windows around something."""

    def detail(p, normal, names):
        there = np.abs((around(p) / 360 * sides) % 1 - 0.5) < size / 2
        names[there & (p[1] > low) & (p[1] < high) & (np.abs(normal[1]) < 0.75)] = light

    return detail


def band(low, high, color="red"):
    def detail(p, normal, names):
        names[(p[1] > low) & (p[1] < high)] = color

    return detail


def both(*details):
    def detail(p, normal, names):
        for one in details:
            one(p, normal, names)

    return detail


def on(angle, radius, y=0):
    a = np.radians(angle)
    return (radius * np.sin(a), y, radius * np.cos(a))


def nozzle(scene, at, radius, flame, color="blue"):
    x, y, z = at
    scene.add(lathe([(radius, 0), (radius * 0.92, 2), (radius * 0.55, radius * 1.1)]), "dark", (x, y - radius * 1.1, z), part=ENGINE, detail=band(0, 1.4, "gray"))
    scene.fire((x, y - radius * 1.0, z), flame, radius * 0.98, color)


def rocket(scene, at, radius, height, flame, color="blue", tip="red", part=ENGINE):
    """A booster with a pointed nose and a nozzle."""
    nose = radius * 2.1
    shape = lathe([(radius, 0), (radius, height), (radius * 0.55, height + nose * 0.6), (0.2, height + nose)])

    def paint(p, normal, names):
        panels(9, 4)(p, normal, names)
        names[p[1] > height + 0.5] = tip
        names[(p[1] > height * 0.72) & (p[1] < height * 0.72 + 3)] = "red"
        names[p[1] < 3] = "dark"

    scene.add(shape, "white", at, part=part, detail=paint)
    nozzle(scene, at, radius * 0.72, flame, color)


def solar(scene, at, width, height, rot=None, arm=0):
    """A panel, with the middle of its inner edge at `at`. A negative width goes left."""
    rot = np.eye(3) if rot is None else rot
    side = np.sign(width)
    if arm:
        scene.add(tube(1.3, arm), "gray", at, rot @ turn(z=-90 * side), POWER)
    middle = np.asarray(at, float) + rot @ np.array([side * arm + width / 2, 0, 0])

    def paint(p, normal, names):
        names[(np.abs((p[0] + 4) % 8 - 4) < 0.6) | (np.abs((p[1] + 3) % 6 - 3) < 0.6)] = "glass"
        names[(np.abs(p[0]) > abs(width) / 2 - 1.1) | (np.abs(p[1]) > height / 2 - 1.1)] = "glass"

    scene.add(box(abs(width), height, 1.6), "blue", middle, rot, POWER, paint)


def dish(scene, at, radius, front=0.3):
    """An antenna that looks to the upper left of the picture. `front` is how much of it
    looks at us. With too much of that, it's an eye."""
    y = scene.view.T @ np.array([-0.82, 0.57, 0]) * np.sqrt(1 - front**2) + scene.view.T @ np.array([0, 0, front])
    x = np.cross(y, scene.view.T @ np.array([0, 0, 1]))
    x /= np.linalg.norm(x)
    rot = np.stack([x, y, np.cross(x, y)], axis=1)
    at = np.asarray(at, float)

    def paint(p, normal, names):
        names[normal[1] < 0] = "gray"

    scene.add(lathe([(0.8, -radius * 0.7), (0.8, 0), (radius * 0.6, radius * 0.16), (radius, radius * 0.5), (radius, radius * 0.6), (0.1, radius * 0.14)]), "white", at, rot, COMMS, paint)
    beam(scene, at + rot @ np.array([0, radius * 0.1, 0]), at + rot @ np.array([0, radius * 1.05, 0]), 0.9, "red", COMMS)


def beam(scene, start, end, thick, material="gray", part=OWN, detail=None):
    """A straight bar between two places."""
    start, end = np.asarray(start, float), np.asarray(end, float)
    way = end - start
    long = np.linalg.norm(way)
    y = way / long
    x = np.cross(y, [0.12, 0.2, 1])
    x /= np.linalg.norm(x)
    scene.add(tube(thick, long), material, start, np.stack([x, y, np.cross(x, y)], axis=1), part, detail)


def stripes(step, one, other):
    def detail(p, normal, names):
        names[(p[1] % (2 * step)) < step] = other
        names[(p[1] % (2 * step)) >= step] = one

    return detail


# ------------------------------------------------------------------ The spaceplane --
def wing(scene, points, z, part, detail=None, material="gray", thick=2.4, tip=0):
    for side in (1, -1):
        scene.add(plate([(side * x, y) for x, y in points], thick), material, (0, 0, z), turn(y=side * tip), part, detail)


def racer(mark):
    s = Scene(tilt=34, lean=25, spin=28, size=(1.18, 1.2, 1.24)[mark - 2])
    long = {2: 70, 3: 76, 4: 80}[mark]
    span = {2: 58, 3: 64, 4: 68}[mark]

    def wings(p, normal, names):
        edge = np.abs(p[0]) * 1.12 + p[1]
        names[(edge > 18) & (edge < 40)] = "red"
        names[np.abs((np.abs(p[0]) + 4) % 9 - 4) < 0.45] = "gray-"

    wing(s, [(8, 34), (span, -38), (span, -56), (30, -50), (8, -52)], -5, HULL, wings, "white")
    # Solar cells lie on the wings.
    wing(s, [(17, -10), (span - 14, -40), (span - 18, -47), (17, -42)], -3.2, POWER, grid(5.5, "blue", "glass"), "blue", 1.6)
    hull = [(11, -54), (13, -30), (12.5, 12), (9, 40), (4, long - 14), (0.2, long)]
    s.add(lathe(hull), "white", detail=both(panels(12, 8), band(-22, -18)))
    # The heat shield is its nose.
    s.add(lathe([(9.6, 38), (4.8, long - 14), (0.2, long + 2)]), "red", part=SHIELD, detail=band(38, 40.5, "white"))
    s.add(lathe([(0.2, 0), (6, 5), (6.6, 14), (4, 24), (0.2, 31)]), "glass", (0, 12, 9.5), turn(x=-6), HABITAT, lambda p, n, names: names.__setitem__((np.abs(p[1] - 11) < 0.6) | (np.abs(p[1] - 19) < 0.6) | (np.abs(p[0]) < 0.5), "blue"))
    s.add(pill(6.2, 34), "white", (0, -30, 10), None, HABITAT, both(panels(8, 4), band(26, 29)))
    for side in (1, -1):
        s.add(pill(4.6, 34), "blue", (side * 17, -44, 5), None, TANKS, both(band(8, 10, "white"), band(24, 26, "white")))
        s.add(plate([(0, 0), (0, 26), (17, 4), (17, -8)], 2), "red", (side * 11, -50, 2), turn(y=-90 + side * 24), HULL, lambda p, n, names: names.__setitem__(p[0] > 12, "white"))
    engines = {2: [(-7, 0), (7, 0)], 3: [(-8, 3), (8, 3), (0, -7), (0, 10)], 4: [(-9, 0), (9, 0), (0, -8), (0, 9)]}[mark]
    for x, z in engines:
        nozzle(s, (x, -52, z), 6.4, {2: 50, 3: 56, 4: 62}[mark])
    # Its antenna is a fin.
    s.add(plate([(0, 0), (0, 20), (9, 2), (9, -3)], 1.6), "white", (0, 6, 12), turn(y=-90), COMMS, lambda p, n, names: names.__setitem__(p[0] > 6.4, "red"))
    if mark >= 3:
        # Small wings in front, and an engine on each tip.
        wing(s, [(6, 44), (27, 24), (27, 16), (8, 24)], 0, OWN, lambda p, n, names: names.__setitem__(np.abs(p[0]) > 20, "red"), "white")
        for side in (1, -1):
            rocket(s, (side * span, -66, -5), 5.4, 34, 34, part=OWN)
    if mark == 4:
        # A second pair of wings, and a ring that catches the air.
        for side in (1, -1):
            s.add(plate([(side * x, y) for x, y in [(8, -4), (50, 8), (54, 2), (48, -14), (8, -34)]], 2.2), "red", (0, 0, 2), turn(y=-side * 34), OWN, lambda p, n, names: names.__setitem__(np.abs(p[0]) > 38, "white"))
        s.add(hoop(25, 2.4, 13), "white", (0, -52, 0), None, OWN, lambda p, n, names: names.__setitem__((np.abs(p[1]) < 2) | (np.abs((around(p) / 30) % 1 - 0.5) < 0.06), "red"))
        s.add(hoop(21.8, 0.9, 9), "glass", (0, -53, 0), None, OWN)
    return s


def explorer(mark):
    s = Scene(tilt=34, lean=25, spin=28, size=(1.16, 1.2, 1.26)[mark - 2])
    span = {2: 50, 3: 56, 4: 60}[mark]
    wing(s, [(10, 14), (span, -20), (span, -44), (10, -50)], -7, HULL, lambda p, n, names: names.__setitem__((p[1] + np.abs(p[0]) * 0.68 > 14) | (np.abs(p[0]) > span - 4), "red"), "white")
    s.add(lathe([(12, -54), (17, -36), (17.5, 18), (15, 32), (12, 38)]), "white", detail=both(panels(12, 8), band(-32, -28)))
    # A glass dome instead of a nose, with a telescope in it.
    s.add(lathe([(14.5, 34), (15.5, 38), (14.5, 41)]), "red", part=SHIELD)
    s.add(lathe([(13.5, 40), (13, 47), (10, 54), (5.5, 58.5), (0.2, 60)]), "glass", part=HABITAT, detail=lambda p, n, names: names.__setitem__((np.abs((around(p) / 45) % 1 - 0.5) < 0.05) | (np.abs(p[1] - 48) < 0.6), "white"))
    s.add(box(15, 34, 8, 2), "white", (0, 0, 15), None, HABITAT, lambda p, n, names: names.__setitem__((np.abs(p[0]) < 5) & (np.abs((p[1] + 5) % 10 - 5) < 3) & (n[2] > 0.6), "glass"))
    for side in (1, -1):
        s.add(pill(5.2, 30), "blue", (side * 20, -42, 2), None, TANKS, both(band(7, 9, "white"), band(21, 23, "white")))
        wide = {2: 34, 3: 40, 4: 40}[mark]
        solar(s, (side * 15, 24, -4), side * wide, 20, turn(z=side * 14), 9)
        if mark >= 3:
            solar(s, (side * 15, 2, -5), side * (wide + 8), 17, turn(z=side * 6), 14)
        nozzle(s, (side * 7, -52, 0), 6.2, 42)
    nozzle(s, (0, -52, 9), 5.4, 36)
    dish(s, (-13, 16, 17), {2: 14, 3: 16, 4: 18}[mark], 0.42)
    probes = {2: [(-1, 34), (1, 34)], 3: [(-1, 30), (1, 30), (-1, 45), (1, 45)], 4: [(-1, 26), (1, 26), (-1, 40), (1, 40), (-1, 54), (1, 54)]}[mark]
    for side, x in probes:
        y = -30 - x * 0.3
        s.add(pill(4.4, 17), "gold", (side * x, y, -1), None, OWN, both(windows(8, 11, 4, 0.5), band(3, 5, "dark")))
        s.add(tube(0.7, 8), "gray", (side * x, y + 16, -1), None, OWN)
    if mark >= 3:
        # A long boom keeps the finest instrument away from the ship.
        beam(s, (0, 58, 0), (0, 92, 0), 1.3, "gray", OWN, stripes(4, "white", "red"))
        s.add(ball(3.4), "gold", (0, 93, 0), None, OWN)
        for side in (1, -1):
            beam(s, (0, 80, 0), (side * 13, 72, 0), 0.8, "gray")
            s.add(ball(2.2), "glass", (side * 13, 72, 0), None, OWN)
    if mark == 4:
        # The large telescope.
        rot = turn(z=-6)
        s.add(tube(10.5, 62), "white", (24, -34, 15), rot, OWN, both(panels(10, 6), band(12, 15), band(50, 53)))
        s.add(lathe([(12, 0), (12, 5), (9.5, 5), (9.5, 4)]), "gray", (24 + 6.2, 27.6, 15), rot, OWN)
        s.add(tube(9.6, 0.8), "glass", (24 + 6.4, 32, 15), rot, OWN)
        dish(s, (-32, -22, 10), 11)
    return s


# ---------------------------------------------------------------- The heavy rocket --
def rocket_core(s, top, width=14, name=True):
    def paint(p, normal, names):
        panels(12, 8)(p, normal, names)
        names[(p[1] > -52) & (p[1] < -47)] = "red"
        names[(p[1] > top - 7) & (p[1] < top - 4)] = "red"

    s.add(lathe([(width - 1, -60), (width, -52), (width, top)]), "white", detail=paint)


def builder(mark):
    s = Scene(tilt=32, lean=15, spin=18, size=(1.12, 1.18, 1.2)[mark - 2])
    rocket_core(s, 34)
    boosters = {2: 4, 3: 6, 4: 8}[mark]
    for n in range(boosters):
        x, _, z = on(360 / boosters * n + 20, 24 if mark < 4 else 27)
        rocket(s, (x, -58, z), 6.6 if mark < 4 else 6.8, 34, 30, "red")
    nozzle(s, (0, -60, 0), 9, 40, "red")
    for n in range(6):
        x, _, z = on(60 * n + 10, 19.5)
        s.add(pill(5.6, 22), "blue", (x, 0, z), None, TANKS, band(9, 11.5, "white"))
    s.add(lathe([(14, 32), (21, 36), (21, 50), (16, 54)]), "white", part=HABITAT, detail=both(panels(30, 12), windows(39, 46, 12, 0.5)))
    for side in (1, -1):
        solar(s, (side * 14, 27, 0), side * 40, 20, turn(z=side * 3, y=-18), 12)
    s.add(lathe([(24, 54), (24, 56), (13, 62)]), "red", part=SHIELD, detail=band(54, 55.6, "white"))
    s.add(lathe([(13, 61), (9, 72), (4, 78), (0.2, 80)]), "white", part=SHIELD, detail=band(73, 81))
    dish(s, (-20, 56, 12), 8.5)
    # A ring of girders carries the cranes.
    ring = {2: 30, 3: 34, 4: 37}[mark]
    s.add(hoop(ring, 2, 4), "gold", (0, 24, 0), None, OWN, lambda p, n, names: names.__setitem__((around(p) / 12) % 1 < 0.45, "dark"))
    for n in range(4):
        beam(s, on(90 * n + 45, 13, 24), on(90 * n + 45, ring, 24), 1.2)
    arms = {2: [-62, 62], 3: [-68, 68, 14, 180], 4: [-70, 70, -8, 160]}[mark]
    for n, angle in enumerate(arms):
        up = {2: 66, 3: 72, 4: 78}[mark] - 8 * (n > 1)
        elbow = on(angle, ring + 16, up - 16)
        hook = on(angle, ring - 6, up + 6)
        beam(s, on(angle, ring, 24), elbow, 2.5, "gold", OWN, stripes(4, "gold", "dark"))
        s.add(ball(3.8), "gray", elbow, None, OWN)
        beam(s, elbow, hook, 2.1, "gold")
        s.add(box(6, 5, 6), "red", hook, None, OWN)
    if mark >= 3:
        # The beams that it brings along.
        for n in range(3):
            x, _, z = on(-28 + n * 11, 24)
            beam(s, (x, -34, z + 8), (x, 12, z + 8), 1.9, "gray", OWN, stripes(5, "gray", "white"))
    if mark == 4:
        # A piece of a new station hangs between the cranes.
        s.add(hoop(31, 5, 12), "white", (0, 88, 0), None, OWN, both(windows(-3, 2.5, 26, 0.5), band(-6, -4.4), lambda p, n, names: names.__setitem__((np.abs((around(p) / 30) % 1 - 0.5) < 0.05), "dark")))
        for n in range(3):
            beam(s, (0, 82, 0), on(120 * n + 30, 27, 88), 1.5)
    return s


def launcher(mark):
    s = Scene(tilt=32, lean=15, spin=18, size=(1.12, 1.16, 1.2)[mark - 2])
    rocket_core(s, 30)
    cores = {2: 2, 3: 4, 4: 6}[mark]
    for n in range(cores):
        x, _, z = on(360 / cores * n + (90 if mark == 2 else 45 if mark == 3 else 30), 25)
        rocket(s, (x, -60, z), 9 if mark < 4 else 8.4, {2: 40, 3: 56, 4: 62}[mark], 36, "red", part=ENGINE)
    nozzle(s, (0, -60, 0), 9, 42, "red")
    for n in range(8):
        x, _, z = on(45 * n, 17.5)
        s.add(pill(4.6, 19), "blue", (x, 10, z), None, TANKS, band(8, 10, "white"))
    s.add(lathe([(14, 28), (18.5, 32), (18.5, 42), (17, 45)]), "white", part=HABITAT, detail=windows(34, 40, 12, 0.5))
    for side in (1, -1):
        solar(s, (side * 14, 24, 0), side * 38, 18, turn(z=side * 3, y=-18), 16)
    s.add(hoop(20, 2, 4), "red", (0, 46, 0), None, SHIELD)
    dish(s, (-24, 40, 12), 8.5)

    def satellite(at, size, rot=None):
        rot = np.eye(3) if rot is None else rot
        at = np.asarray(at, float)
        s.add(box(9 * size, 11 * size, 9 * size, 0.6), "gold", at, rot, OWN, grid(4 * size, "gold", "gold-"))
        for side in (1, -1):
            s.add(box(15 * size, 8 * size, 1.4), "blue", at + rot @ np.array([side * 13 * size, 0, 0]), rot, OWN, grid(4, "blue", "glass"))
        s.add(lathe([(0.8, 0), (5 * size, 3 * size), (5 * size, 4 * size), (0.2, 2 * size)]), "white", at + rot @ np.array([0, 5.5 * size, 0]), rot, OWN)

    if mark == 2:
        def fairing(p, normal, names):
            panels(14, 4)(p, normal, names)
            names[p[1] > 82] = "red"
            names[np.abs(p[0]) < 0.7] = "dark"

        s.add(lathe([(17, 46), (22, 52), (22, 68), (17, 80), (8, 90), (0.2, 95)]), "white", part=OWN, detail=fairing)
    else:
        # The nose is open like a flower.
        petals = 4
        for n in range(petals):
            angle = 360 / petals * n + 45
            out = {3: 24, 4: 34}[mark]
            rot = turn(y=angle) @ turn(x=out)
            s.add(plate([(-11, 0), (11, 0), (13, 16), (9, 32), (0, 42), (-9, 32), (-13, 16)], 2.2), "white", on(angle, 15, 46), rot, OWN, lambda p, n, names: (names.__setitem__(p[1] > 31, "red"), names.__setitem__(np.abs(p[0]) < 0.5, "white-")))
        satellite((0, 64 if mark == 3 else 70, 0), 1.25 if mark == 3 else 1.7, turn(y=-14))
        s.add(tube(4, 14), "gray", (0, 45, 0), None, OWN)
    racks = {2: [(-52, 0)], 3: [(-50, -4), (52, 4)], 4: [(-54, 0), (54, -2)]}[mark]
    for x, y in racks:
        side = np.sign(x)
        beam(s, (side * 14, -8 + y, 8), (x * 0.86, y - 4, 12), 1.2)
        satellite((x, y, 12), 0.9, turn(z=side * 8, y=-10))
    return s


# ----------------------------------------------------------------- The cargo hauler --
def cab(s, y, mark):
    def paint(p, normal, names):
        names[(np.abs(p[1] + 1) < 4.5) & (np.abs((p[0] + 3.7) % 7.4 - 3.7) < 3) & (normal[2] > 0.6)] = "glass"
        names[(np.abs(p[1] + 1) < 4.5) & (np.abs((p[2] + 3.7) % 7.4 - 3.7) < 3) & (np.abs(normal[0]) > 0.6)] = "glass"
        names[p[1] < -9.5] = "red"

    s.add(box(31, 24, 25, 2.5), "white", (0, y, 0), None, HABITAT, paint)


def spine(s, low, high):
    s.add(box(11, high - low, 11), "dark", (0, (high + low) / 2, 0), None, HULL, lambda p, n, names: names.__setitem__(np.abs((p[1] + 4) % 8 - 4) < 0.7, "gray"))


def engines(s, y, wide, count, flame):
    def paint(p, normal, names):
        names[(p[1] > 7) & (p[1] < 9.5)] = "red"
        names[(np.abs((p[0] + 7) % 14 - 7) < 0.45) & (names == "white")] = "white-"

    s.add(box(wide, 23, 26, 2), "white", (0, y, 0), None, ENGINE, paint)
    for n in range(count):
        x = (n - (count - 1) / 2) * (wide - 10) / max(1, count - 1)
        nozzle(s, (x, y - 11, 5 if n % 2 else -5), 6.6, flame)


def tanker(mark):
    s = Scene(tilt=32, lean=14, spin=24, size=(1.1, 1.14, 1.16)[mark - 2])
    rows = {2: 1, 3: 2, 4: 3}[mark]
    size = {2: 22, 3: 18.5, 4: 15.5}[mark]
    low, high = -52, 58
    spine(s, low, high)
    engines(s, -58, {2: 44, 3: 50, 4: 56}[mark], {2: 3, 3: 4, 4: 5}[mark], {2: 40, 3: 44, 4: 48}[mark])
    cab(s, 64, mark)

    def belt(p, normal, names):
        names[np.abs(p[1]) < 1.8] = "white"
        names[np.abs(np.abs(p[1]) - size * 0.62) < 0.5] = "blue-"

    for row in range(rows):
        y = {2: [0], 3: [-20, 22], 4: [-26, 5, 36]}[mark][row]
        for side in (1, -1):
            for depth in ((0,) if mark < 4 else (0,)):
                s.add(ball(size), "blue", (side * (size + 6), y, depth), None, OWN, belt)
                s.add(hoop(size * 0.45, 1.4), "gray", (side * (size + 6), y + size * 0.88, depth), None, OWN)
            beam(s, (side * 4, y - size * 0.9, 4), (side * (size + 6), y - size * 0.9, 4), 1.6)
        # The tanks that it always had are between them, in front.
        s.add(pill(6, {2: 34, 3: 28, 4: 24}[mark]), "blue", (0, y - {2: 17, 3: 14, 4: 12}[mark], 13), None, TANKS, band(8, 10.5, "white"))
    for side in (1, -1):
        solar(s, (side * 20, -46, -4), side * {2: 36, 3: 36, 4: 34}[mark], 20, turn(z=side * 4), 12)
    for side in (1, -1):
        s.add(box(13, 12, 14, 1.5), "white", (side * 12, 46, 9), None, HABITAT, lambda p, n, names: names.__setitem__((np.abs(p[1]) < 3) & (np.abs(p[0]) < 4) & (n[2] > 0.6), "glass"))
    s.add(box({2: 48, 3: 54, 4: 60}[mark], 4, 40), "red", (0, 82, 0), turn(x=6), SHIELD, lambda p, n, names: names.__setitem__(n[1] < -0.5, "white"))
    dish(s, (-25, 68, 10), 9)
    if mark >= 3:
        # Pipes from tank to tank.
        for side in (1, -1):
            beam(s, (side * (size + 6), -36, size * 0.8), (side * (size + 6), 38, size * 0.8), 1.7, "red")
    if mark == 4:
        # What it can't burn, it radiates.
        for side in (1, -1):
            beam(s, (side * 54, -30, -8), (side * 54, 34, -8), 1.5)
            for n in range(3):
                beam(s, (side * 30, -20 + 20 * n, -8), (side * 54, -20 + 20 * n, -8), 1.3)
                s.add(box(24, 13, 1.6), "red", (side * 60, -20 + 20 * n, -8), None, OWN, grid(4, "red", "gold"))
    return s


def trader(mark):
    s = Scene(tilt=32, lean=14, spin=24, size=(1.1, 1.14, 1.18)[mark - 2])
    spine(s, -52, 58)
    engines(s, -58, {2: 44, 3: 50, 4: 56}[mark], {2: 3, 3: 4, 4: 5}[mark], {2: 38, 3: 42, 4: 46}[mark])
    cab(s, 64, mark)
    colors = ["red", "gold", "white", "blue", "green", "red", "white", "gold", "blue", "green", "white", "red"]

    def ribs(color):
        def detail(p, normal, names):
            names[np.abs((p[0] + 2) % 4 - 2) < 0.5] = color + "-"
            names[np.abs(p[1]) > 7.2] = color + "-"

        return detail

    rows = {2: 4, 3: 5, 4: 5}[mark]
    lanes = {2: [(-15, 0), (15, 0)], 3: [(-15, 0), (15, 0), (0, 16)], 4: [(-34, -2), (-15, 0), (15, 0), (34, -2), (0, 16)]}[mark]
    for lane, (x, z) in enumerate(lanes):
        for row in range(rows):
            if mark == 4 and abs(x) > 30 and row in (0, 4):
                continue
            color = colors[(lane * 5 + row * 3 + mark) % len(colors)]
            s.add(box(17, 16, 17, 0.6), color, (x, -32 + 17.4 * row, z), None, OWN, ribs(color))
    for side in (1, -1):
        solar(s, (side * 20, -47, -4), side * 36, 18, turn(z=side * 4), 13)
        s.add(pill(5.6, 25), "blue", (side * 20, -64, 13), None, TANKS, band(8, 10.5, "white"))
    s.add(box({2: 48, 3: 54, 4: 62}[mark], 4, 40), "red", (0, 82, 0), turn(x=6), SHIELD, lambda p, n, names: names.__setitem__(n[1] < -0.5, "white"))
    dish(s, (-25, 68, 10), 9)
    if mark >= 3:
        # A crane that runs along the containers.
        for side in (1, -1):
            beam(s, (side * 28, 10, 12), (side * 28, 10, 32), 1.7, "gold")
        beam(s, (-29, 10, 32), (29, 10, 32), 2.2, "gold", OWN, stripes(4, "gold", "dark"))
        s.add(box(7, 7, 7), "gray", (6, 10, 30), None, OWN)
    if mark == 4:
        # The market, with its lights on.
        s.add(lathe([(17, 0), (17, 7), (14, 14), (8, 19), (0.2, 21)]), "glass", (0, 86, 0), None, OWN, both(windows(1.5, 5.5, 14, 0.55, "gold"), lambda p, n, names: names.__setitem__((np.abs((around(p) / 40) % 1 - 0.5) < 0.05) & (p[1] > 7), "white")))
    return s


# -------------------------------------------------------------------- The ring ship --
def ring_core(s, top):
    s.add(lathe([(8, -44), (9.5, -30), (9.5, top)]), "white", detail=both(panels(11, 6), band(-6, -3)))
    s.add(lathe([(9, -56), (15, -48), (15, -38), (9, -32)]), "gray", part=ENGINE, detail=band(-45, -42, "red"))
    nozzle(s, (0, -54, 0), 11, 40)
    for n in range(4):
        x, _, z = on(90 * n + 20, 17)
        nozzle(s, (x, -44, z), 4.6, 24, "red")
        x, _, z = on(90 * n + 65, 16)
        s.add(pill(6.2, 24), "blue", (x, -38, z), None, TANKS, band(9, 11.5, "white"))


def wheel(s, radius, y, part, thick=5.5, high=15, sides=24, light="glass"):
    def paint(p, normal, names):
        far = np.hypot(p[0], p[2])
        outside = far > radius + thick - 1
        names[outside & (np.abs(p[1] + 0.5) < 2.6) & (np.abs((around(p) / 360 * sides * 2) % 1 - 0.5) < 0.27)] = light
        names[outside & (p[1] < -high / 2 + 2)] = "red"
        names[np.abs((around(p) / 360 * sides / 2) % 1 - 0.5) * 2 * np.pi * radius / sides * 2 < 0.6] = "dark"

    s.add(hoop(radius, thick, high), "white", (0, y, 0), None, part, paint)
    for n in range(4):
        beam(s, on(90 * n + 35, 8, y), on(90 * n + 35, radius - thick, y), 2, "gray", part)


def ring_ends(s, top, wide=21):
    for n in range(4):
        angle = 90 * n + 45
        rot = turn(y=angle - 90) @ turn(z=-24)
        solar(s, on(angle, 12, -30), 40, 21, rot, 8)
    s.add(lathe([(6, 0), (wide, 5), (wide, 8), (wide * 0.6, 12), (0.2, 14)]), "red", (0, top, 0), None, SHIELD, band(0, 6.4, "white"))
    dish(s, (-20, top - 6, 10), 9)


def garden(mark):
    s = Scene(tilt=32, lean=16, spin=8, size=(1.14, 1.2, 1.24)[mark - 2])
    top = {2: 44, 3: 56, 4: 66}[mark]
    ring_core(s, top)
    rings = {2: [(58, 6)], 3: [(62, -2), (42, 34)], 4: [(66, -8), (50, 24), (34, 52)]}[mark]
    for n, (radius, y) in enumerate(rings):
        wheel(s, radius, y, HABITAT)

        def trees(p, normal, names, radius=radius):
            a = around(p)
            spot = np.sin(a * 0.31 + radius) + np.sin(a * 0.83) + np.sin(p[0] * 0.9) * np.sin(p[2] * 0.9)
            names[spot > 0.7] = "green-"
            names[spot < -1.3] = "gold"
            names[np.abs((a / 15) % 1 - 0.5) * 15 * np.pi / 180 * radius < 0.55] = "white"

        # Forests under glass, on the inner side of each ring.
        s.add(hoop(radius, 5.6), "green", (0, y + 7.5, 0), None, OWN, trees)
    size = {2: 0, 3: 0, 4: 17}[mark]
    if size:
        def world(p, normal, names):
            spot = np.sin(p[0] * 0.35 + 1) + np.sin(p[1] * 0.42) + np.sin(p[2] * 0.38)
            names[spot > 0.4] = "green"
            names[np.abs((around(p) / 45) % 1 - 0.5) < 0.025] = "white"
            names[np.abs(p[1]) < 0.7] = "white"

        s.add(ball(size), "blue", (0, top + 24, 0), None, OWN, world)
    ring_ends(s, top - 2 if size else top, 18)
    return s


def city(mark):
    s = Scene(tilt=32, lean=16, spin=8, size=(1.14, 1.2, 1.24)[mark - 2])
    top = {2: 40, 3: 46, 4: 40}[mark]
    ring_core(s, top)
    rings = {2: [(58, 0)], 3: [(64, -6), (40, 30)], 4: [(68, -14), (46, 20)]}[mark]
    rng = np.random.default_rng(5)
    for n, (radius, y) in enumerate(rings):
        wheel(s, radius, y, HABITAT, light="gold")
        count = {2: [12], 3: [18, 9], 4: [22, 12]}[mark][n]
        for k in range(count):
            angle = 360 / count * (k + 0.5)
            high = {2: 16, 3: 22, 4: 28}[mark] * (0.55 + 0.6 * rng.random())
            wide = 8.5 + 2 * rng.random()
            tone = ["white", "glass", "gray", "white", "blue"][int(rng.integers(5))]

            def lights(p, normal, names, tone=tone):
                lit = (np.abs((p[1] + 2) % 4 - 2) < 1.1) & (np.abs((p[0] + p[2] + 1.6) % 3.2 - 1.6) < 0.95) & (np.abs(normal[1]) < 0.5)
                names[lit] = "gold" if tone != "glass" else "white"

            s.add(box(wide, high, wide, 0.4), tone, on(angle, radius, y + 7 + high / 2), turn(y=angle), OWN, lights)
    if mark == 4:
        # The tower in the middle.
        def lights(p, normal, names):
            names[(np.abs((p[1] + 2.5) % 5 - 2.5) < 1.2) & (np.abs((around(p) / 20) % 1 - 0.5) < 0.28) & (np.abs(normal[1]) < 0.6)] = "gold"

        s.add(lathe([(13, 0), (13, 22), (9.5, 24), (9.5, 44), (5, 47), (5, 60), (0.8, 64), (0.8, 78)]), "white", (0, top, 0), None, OWN, lights)
        for n in range(4):
            angle = 90 * n + 45
            solar(s, on(angle, 12, -34), 42, 21, turn(y=angle - 90) @ turn(z=-24), 8)
        s.add(lathe([(14, 0), (24, 4), (24, 7), (13, 9)]), "red", (0, top - 6, 0), None, SHIELD, band(0, 5.4, "white"))
        dish(s, (-24, top + 18, 10), 9)
    else:
        ring_ends(s, top, 18)
    return s


SHIPS = {"plane": (racer, explorer), "rocket": (builder, launcher), "hauler": (tanker, trader), "ring": (garden, city)}


def small(sheet):
    """The same picture with a palette. There are few colors, and none may change: paint.mjs
    knows the flames by them."""
    pixels = np.asarray(sheet).reshape(-1, 4)
    colors, index = np.unique(pixels, axis=0, return_inverse=True)
    out = Image.fromarray(index.reshape(sheet.height, sheet.width).astype(np.uint8), "P")
    out.putpalette(colors[:, :3].tobytes())
    out.info["transparency"] = bytes(colors[:, 3].tolist())
    assert len(colors) <= 256 and (np.asarray(out.convert("RGBA")).reshape(-1, 4)[pixels[:, 3] > 0] == pixels[pixels[:, 3] > 0]).all()
    return out


def draw(ship):
    paths = SHIPS[ship]
    sheet = Image.new("RGBA", (len(paths) * len(MARKS) * WIDTH, 3 * HEIGHT))
    for i, (path, mark) in enumerate((path, mark) for path in paths for mark in MARKS):
        first, second, part = path(mark).pictures()
        sheet.paste(Image.fromarray(first), (i * WIDTH, 0))
        sheet.paste(Image.fromarray(second), (i * WIDTH, HEIGHT))
        mask = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
        mask[part < 255] = np.stack([part * 30] * 3 + [np.full_like(part, 255)], axis=2)[part < 255]
        sheet.paste(Image.fromarray(mask), (i * WIDTH, 2 * HEIGHT))
    out = small(sheet)
    out.save(HERE / f"forms-{ship}.png", optimize=True, transparency=out.info["transparency"])


if __name__ == "__main__":
    for name in sys.argv[1:] or SHIPS:
        draw(name)
