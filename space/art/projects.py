"""Draws the projects (../projects.mjs) into projects.png and projects.json.

    python space/art/projects.py        (needs Pillow)

A column for each project, in the order of PROJECTS, and a row for each of its five levels,
180 by 100 pixels each. A level only has what is new, so a project shows all rows up to its
own level. The second file has the top and the bottom row of each one, by which it grows during
the rides. Helpers come from outposts.py, works.py and salvage.py. The light comes from the
top left, as everywhere.
"""
import json
import math
import random
from pathlib import Path

from PIL import Image

from draw import AZURE, BLUE, COAL, DEEP, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, SKY, SLATE, STONE, WHITE
from outposts import BLACK, DARK, GOLD, HULL, METAL, PAINT, Drawing, bowl
from salvage import cells, plain, spark, turned
from works import GLOW, WOOD, lattice, ring, smoke

W, H = 180, 100
LEVELS = 5
FLOOR = H - 1


def levels():
    return [Drawing(W, H) for _ in range(LEVELS)]


def stripes(d, left, right, y, high=2, tones=(GOLD[1], COAL)):
    """The edge of a building site."""
    d.fill(left, y, right, y + high - 1, lambda a, b: tones[((a + b) // 3) % 2])


def lights(d, left, right, y, step=6, color=GOLD[1]):
    for x in range(left, right + 1, step):
        d.dot(x, y, color)


def door(d, cx, wide=6, high=9, base=FLOOR):
    d.fill(cx - wide // 2 - 1, base - high, cx + wide // 2 + 1, base, SLATE)
    d.fill(cx - wide // 2, base - high + 1, cx + wide // 2, base, MIST)
    d.line(cx, base - high + 1, cx, base, SKY)


def oval(d, cx, cy, rx, ry, thick, tones, front=None):
    """A ring that lies on its side. `front` True has only the half that is closer."""
    for y in range(math.floor(cy - ry), math.ceil(cy + ry) + 1):
        for x in range(math.floor(cx - rx), math.ceil(cx + rx) + 1):
            if front is not None and (y >= cy) != front:
                continue
            out = math.hypot((x - cx) / rx, (y - cy) / ry)
            inside = math.hypot((x - cx) / max(1, rx - thick), (y - cy) / max(1, ry - thick * 0.62))
            if out <= 1 <= inside:
                side = (x - cx) / rx
                d.dot(x, y, tones[0 if side < -0.35 and out > 0.93 else 1 if side < 0.25 else 2 if side < 0.75 else 3])


def drone(d, x, y, color=RED):
    d.fill(x - 3, y, x + 3, y + 2, lambda a, b: HULL[0 if b == y else 1 if a < x + 2 else 2])
    d.line(x - 6, y - 1, x - 3, y, STONE), d.line(x + 3, y, x + 6, y - 1, STONE)
    for side in (-1, 1):
        d.fill(x + side * 6 - 2, y - 2, x + side * 6 + 2, y - 2, PALE)
    d.dot(x - 1, y + 1, color), d.dot(x + 1, y + 1, color), d.dot(x, y + 3, GOLD[1])


def ship(d, x, y, side=1, tones=HULL, trim=RED):
    """A small one that flies by."""
    d.fill(x - 5, y, x + 5, y + 3, lambda a, b: tones[0 if b == y else 1 if b < y + 3 else 2])
    d.fill(x + side * 6, y + 1, x + side * 7, y + 2, trim), d.dot(x + side * 3, y + 1, SKY)
    d.line(x - side * 5, y - 2, x - side * 2, y, trim), d.line(x - side * 5, y + 5, x - side * 2, y + 3, trim)
    for n in range(4):
        d.dot(x - side * (6 + n), y + 1, GLOW[min(3, n)]), d.dot(x - side * (6 + n), y + 2, GLOW[min(3, n)])


def telescope():
    one, two, three, four, five = levels()
    one.box(56, 84, 124, FLOOR, HULL), one.fill(56, 87, 124, 88, lambda x, y: PAINT["red"][1 if x < 104 else 2])
    one.box(50, 94, 130, FLOOR, METAL)
    for x in (62, 70, 103, 111):
        one.window(x, 90, 4, 3)
    door(one, 90, 8, 10)
    # The dome, with a gap for the telescope
    two.dome(90, 83, 31, HULL, 1.02)
    for n in range(31):
        y = 82 - n
        wide = math.sqrt(max(0, 1 - (n / 31.6) ** 2))
        two.fill(92 + 4 * wide * 0.4, y, 94 + 13 * wide, y, NIGHT)
        two.dot(91 + 4 * wide * 0.4, y, STONE), two.dot(95 + 13 * wide, y, STONE)
    for n in (-24, -14):
        for y in range(54, 83):
            if math.hypot(n / 31, (y - 83) / 31.6) < 0.97:
                two.dot(90 + n * math.sqrt(max(0, 1 - ((y - 83) / 31.6) ** 2)), y, GRAY)
    two.fill(58, 81, 122, 84, lambda x, y: PAINT["blue"][0 if y == 81 else 1 if x < 104 else 2])
    # A radio dish
    three.tube(147, 66, 159, FLOOR, HULL, wide_top=6), three.fill(146, 92, 160, 93, lambda x, y: PAINT["red"][1 if x < 154 else 2])
    three.window(151, 80, 3, 3)
    bowl(three, 152, 53, 22, -0.95, HULL, WHITE)
    # Four small ones that listen together
    for x, y, r in ((10, 78, 7), (24, 66, 9), (40, 77, 7)):
        four.tube(x - 2, y, x + 3, FLOOR, METAL, wide_top=3)
        bowl(four, x, y - 3, r, -0.75, METAL, GOLD[1])
    four.box(4, 93, 47, FLOOR, DARK), lights(four, 8, 44, 95, 6, SKY)
    # The large one
    turned(five, 112, 47, 50, 15, -0.72, plain([GOLD[0], GOLD[1], GOLD[2], GOLD[3]]))
    turned(five, 100, 58, 8, 19, -0.72, plain(HULL)), turned(five, 131, 30, 7, 21, -0.72, plain(HULL))
    turned(five, 134, 28, 2, 17, -0.72, lambda u, v: ICE if v < 0.4 else SKY)
    turned(five, 116, 43, 3, 17, -0.72, plain(PAINT["red"]))
    spark(five, 160, 8, 4), spark(five, 143, 4, 2), spark(five, 172, 22, 2)
    return one, two, three, four, five


def elevator():
    one, two, three, four, five = levels()
    one.box(46, 91, 134, FLOOR, METAL), one.box(58, 82, 122, 90, HULL)
    stripes(one, 46, 134, 92), door(one, 90, 8, 8, 90)
    for x in (64, 72, 104, 112):
        one.window(x, 85, 4, 3)
    lights(one, 50, 130, 96, 8, RED)
    lattice(two, 90, 46, 82, 5, 15, METAL)
    two.fill(82, 44, 98, 47, lambda x, y: PAINT["red"][0 if y == 44 else 1 if x < 93 else 2])
    for side in (-1, 1):
        two.line(90 + side * 12, 60, 90 + side * 40, 90, STONE), two.line(90 + side * 7, 48, 90 + side * 30, 81, STONE)
    # The cable goes up and out of the picture.
    for y in range(0, 44):
        for x, tone in ((87, PALE), (88, STONE), (92, GRAY), (93, SLATE)):
            three.dot(x, y, tone)
        if y % 6 == 0:
            three.fill(87, y, 93, y, GRAY)
    three.box(16, 82, 40, FLOOR, HULL), three.dome(28, 81, 12, PAINT["blue"], 0.7), three.window(22, 88, 4, 3), three.window(31, 88, 4, 3)
    three.box(142, 86, 166, FLOOR, HULL), three.dome(154, 85, 12, PAINT["blue"], 0.7), three.window(147, 90, 4, 3), three.window(157, 90, 4, 3)
    # Two cars
    for y, tones in ((56, PAINT["gold"]), (26, PAINT["red"])):
        four.box(81, y, 99, y + 12, HULL), four.fill(81, y + 9, 99, y + 10, lambda a, b, t=tones: t[1 if a < 94 else 2])
        for x in (84, 89, 94):
            four.window(x, y + 3, 3, 4)
        four.fill(86, y - 2, 94, y - 1, STONE), four.fill(86, y + 13, 94, y + 14, SLATE)
    # The station
    for side in (-1, 1):
        left = 90 - 74 if side < 0 else 90 + 34
        turned(five, left + 20, 9, 40, 12, 0, cells(6, 2, 40, 12))
    five.fill(50, 8, 130, 10, lambda x, y: METAL[y - 8])
    five.box(64, 2, 116, 16, HULL), five.fill(64, 12, 116, 13, lambda x, y: PAINT["red"][1 if x < 104 else 2])
    for x in range(68, 113, 6):
        five.window(x, 6, 3, 3)
    five.tube(78, 17, 102, 21, DARK, wide_top=30), lights(five, 82, 98, 18, 4)
    five.lamp(16, 1), five.lamp(163, 1)
    return one, two, three, four, five


def shipyard():
    one, two, three, four, five = levels()
    one.box(14, 91, 166, FLOOR, METAL), stripes(one, 14, 166, 92, 3)
    one.box(70, 86, 110, 90, DARK)
    for x in range(20, 162, 12):
        one.fill(x, 97, x + 5, 98, SLATE)
    one.box(48, 82, 62, 90, HULL), one.window(51, 85, 3, 3), one.window(57, 85, 3, 3)

    def crane(d, cx, side, tones):
        lattice(d, cx, 14, 90, 3, 8, tones)
        d.box(cx - 5, 9, cx + 5, 16, PAINT["red"]), d.window(cx - 2, 11, 4, 3)
        d.fill(cx - 10, 88, cx + 10, 90, lambda x, y: DARK[0 if y == 88 else 1])
        # Its arm, and what hangs on it
        for n in range(6, 48):
            d.dot(cx + side * n, 12, tones[0]), d.dot(cx + side * n, 16, tones[2])
            if n % 4 == 0:
                d.line(cx + side * n, 12, cx + side * (n + 2), 16, tones[1])
        d.line(cx + side * 40, 17, cx + side * 40, 30, STONE), d.fill(cx + side * 40 - 1, 31, cx + side * 40 + 1, 33, GOLD[1])
        d.box(min(cx - side * 6, cx - side * 15), 11, max(cx - side * 6, cx - side * 15), 19, DARK)

    crane(two, 26, 1, METAL), crane(three, 154, -1, METAL)
    three.box(118, 80, 134, 90, PAINT["blue"]), three.box(121, 72, 131, 79, PAINT["gold"])
    # The hull, with frames where it's still open
    four.tube(76, 46, 104, 80, HULL)
    for y in range(28, 46):
        half = 14 * math.sqrt(1 - ((46 - y) / 22) ** 2)
        four.dot(90 - half, y, PALE), four.dot(90 + half, y, STONE)
        if y % 5 == 0:
            four.fill(90 - half, y, 90 + half, y, GRAY)
        if y % 5 in (1, 2):
            four.dot(90, y, SLATE)
    four.fill(76, 52, 104, 53, SLATE), four.fill(76, 66, 104, 67, SLATE), four.tube(80, 81, 100, 86, DARK, wide_top=26)
    for x in (70, 110):
        four.line(x, 24, x, 86, STONE)
        for y in range(28, 86, 10):
            four.line(x, y, x + (6 if x < 90 else -6), y, GRAY)
    # Finished
    for y in range(22, 47):
        half = 14 * math.sqrt(max(0, 1 - ((46 - y) / 25) ** 2))
        five.fill(90 - half, y, 90 + half, y, lambda x, b, h=half: PAINT["red"][0 if x < 90 - h * 0.35 else 1 if x < 90 + h * 0.3 else 2 if x < 90 + h * 0.75 else 3])
    five.fill(76, 47, 104, 48, lambda x, y: GOLD[1 if x < 96 else 2])
    five.window(84, 55, 5, 5), five.window(93, 55, 5, 5), five.fill(76, 72, 104, 74, lambda x, y: PAINT["blue"][1 if x < 96 else 2])
    for side in (-1, 1):
        for n in range(16):
            a, b = sorted((90 + side * 15, 90 + side * (15 + n // 2)))
            five.fill(a, 72 + n, b, 72 + n, PAINT["red"][1 if side < 0 else 3])
    lights(five, 18, 162, 96, 8, GOLD[1]), spark(five, 90, 12, 3), five.fill(82, 87, 98, 88, GLOW[2])
    return one, two, three, four, five


def reactor():
    one, two, three, four, five = levels()
    one.box(44, 90, 136, FLOOR, METAL), stripes(one, 44, 136, 91)
    one.tube(72, 80, 108, 89, DARK, wide_top=24)
    for x in (52, 60, 120, 128):
        one.tube(x - 2, 82, x + 2, 90, HULL)
    one.line(52, 82, 74, 82, GRAY, 1), one.line(106, 82, 128, 82, GRAY, 1), lights(one, 48, 132, 96, 7, SKY)
    for side in (-1, 1):
        two.line(90 + side * 22, 66, 90 + side * 30, 90, STONE, 3)
    oval(two, 90, 64, 42, 13, 9, METAL)
    for a in range(0, 360, 30):
        x, y = 90 + 37 * math.cos(math.radians(a)), 64 + 10.4 * math.sin(math.radians(a))
        two.fill(x - 1, y - 1, x + 1, y + 1, BLUE), two.dot(x - 1, y - 1, SKY)
    # The core
    for y in range(28, 78):
        for x in range(62, 119):
            far = math.hypot(x - 90, y - 52)
            if far <= 16:
                three.dot(x, y, GLOW[0] if far < 5 else GLOW[1] if far < 9 else GLOW[2] if far < 13 else GOLD[2])
            elif far <= 18:
                three.dot(x, y, MIST if x + y < 142 else SKY)
    three.fill(84, 70, 96, 80, lambda x, y: METAL[0 if x < 87 else 1 if x < 93 else 2])
    oval(three, 90, 64, 42, 13, 9, METAL, True)
    for side, x in ((-1, 22), (1, 158)):
        four.tube(x - 14, 48, x + 14, FLOOR, HULL, wide_top=18)
        four.fill(x - 9, 50, x + 9, 52, lambda a, b, x=x: PAINT["red"][1 if a < x + 3 else 2])
        four.fill(x - 8, 47, x + 8, 48, SLATE), smoke(four, x, 46, x, 30, (PALE, GRAY, WHITE))
        four.fill(x - 14, 90, x + 14, 91, STONE), four.line(x - side * 12, 95, 90 - side * 46, 95, STONE, 1)
    # Its light goes up between the rings.
    for y in range(0, 36):
        half = 2 + (36 - y) * 0.05
        five.fill(90 - half, y, 90 + half, y, lambda a, b, y=y: WHITE if abs(a - 90) < 1 else GOLD[0] if (a + y) % 3 else GOLD[1])
    oval(five, 90, 38, 32, 9, 6, PAINT["gold"])
    for side in (-1, 1):
        five.line(90 + side * 30, 40, 90 + side * 34, 62, GOLD[2], 1)
        x, y = 90 + side * 17, 52
        for n, up in enumerate((3, -4, 5, -3, 4)):
            five.line(x, y, x + side * 4, y + up, SKY if n % 2 else WHITE), (x := x + side * 4), (y := y + up)
    spark(five, 90, 52, 9)
    return one, two, three, four, five


def station():
    one, two, three, four, five = levels()
    one.box(60, 92, 120, FLOOR, METAL), stripes(one, 60, 120, 93), one.box(72, 85, 108, 91, HULL)
    one.window(77, 87, 3, 3), one.window(100, 87, 3, 3), door(one, 90, 5, 5, 91)
    lattice(one, 90, 60, 85, 3, 6)
    # The hub
    for y in range(56, 64):
        two.fill(85, y, 95, y, METAL[1 if y % 2 else 2])
    two.ball(90, 45, 14, HULL), two.fill(77, 44, 103, 47, lambda x, y: PAINT["red"][1 if x < 95 else 2] if abs(x - 90) < 13.6 else None)
    for x in (81, 87, 93):
        two.window(x, 37, 3, 3)
    two.line(90, 20, 90, 31, GRAY), two.lamp(90, 18)

    def half(d, side):
        for y in range(3, 90):
            for x in range(42, 139):
                if (x - 90) * side < (0 if side > 0 else 1):
                    continue
                far = math.hypot(x - 90, (y - 45) / 0.92)
                if 36 <= far <= 45:
                    light = -(x - 90) - (y - 45)
                    d.dot(x, y, SLATE if abs(far - 40.5) < 0.6 else HULL[0 if light > 34 and far > 40 else 1 if light > -12 else 2 if light > -44 else 3])
        for turn in (0, 0.9, -0.9):
            c, s = math.cos(turn) * side, math.sin(turn)
            d.line(90 + 15 * c, 45 + 14 * s, 90 + 36 * c, 45 + 33 * s, PALE), d.line(90 + 15 * c, 46 + 14 * s, 90 + 36 * c, 46 + 33 * s, STONE)

    half(three, 1), half(four, -1)
    for a in range(0, 360, 12):
        x, y = 90 + 38.4 * math.cos(math.radians(a)), 45 + 35.4 * math.sin(math.radians(a))
        five.dot(x, y, GOLD[1] if a % 36 else SKY), five.dot(x + 1, y, GOLD[0] if a % 36 else ICE)
    for side in (-1, 1):
        turned(five, 90 + side * 64, 45, 32, 14, 0, cells(5, 2, 32, 14))
        a, b = sorted((90 + side * 45, 90 + side * 48))
        five.fill(a, 44, b, 46, METAL[1])
    ship(five, 24, 16, 1), ship(five, 154, 74, -1, trim=BLUE), ship(five, 150, 12, -1)
    return one, two, three, four, five


def hangar():
    one, two, three, four, five = levels()
    one.box(34, 74, 124, FLOOR, METAL), one.fill(46, 80, 112, FLOOR, NIGHT)
    for x in range(46, 113, 11):
        one.line(x, 80, x, FLOOR, SLATE)
    stripes(one, 34, 124, 75), one.fill(46, 80, 112, 82, SLATE)
    one.window(38, 84, 4, 3), one.window(116, 84, 4, 3)
    # The roof
    two.dome(79, 73, 47, HULL, 0.72)
    for n in range(-36, 40, 12):
        for y in range(38, 74):
            if math.hypot(n / 47, (y - 73) / 33.8) < 0.98:
                two.dot(79 + n, y, GRAY)
    two.fill(32, 71, 126, 73, lambda x, y: PAINT["blue"][0 if y == 71 else 1 if x < 104 else 2])
    two.box(62, 52, 96, 63, PAINT["blue"])
    for x in (66, 73, 80, 87):
        two.window(x, 55, 4, 5)
    # The tower
    three.tube(143, 46, 157, FLOOR, HULL, wide_top=9), three.fill(142, 90, 158, 92, lambda x, y: PAINT["red"][1 if x < 152 else 2])
    three.box(134, 28, 166, 45, HULL), three.fill(136, 32, 164, 39, lambda x, y: SLATE if x % 6 == 4 else SKY if y > 33 or x > 150 else ICE)
    three.fill(134, 42, 166, 43, lambda x, y: PAINT["red"][1 if x < 156 else 2])
    three.line(150, 12, 150, 27, GRAY), three.lamp(150, 10), three.line(144, 18, 156, 18, STONE)
    # Drones that wait
    four.box(4, 94, 30, FLOOR, DARK)
    for y in (58, 74, 90):
        four.fill(4, y + 4, 30, y + 5, lambda a, b, y=y: METAL[0 if b == y + 4 else 2])
        drone(four, 17, y, SKY)
    four.line(4, 50, 4, 94, GRAY), four.line(30, 50, 30, 94, STONE), four.lamp(4, 48), four.lamp(30, 48)
    # And those that fly
    for y in range(83, 100):
        five.fill(48, y, 110, y, lambda a, b, y=y: GOLD[1] if (a - 79) ** 2 / 900 + (y - 99) ** 2 / 120 < 0.35 else GOLD[2] if (a - 79) ** 2 / 900 + (y - 99) ** 2 / 200 < 0.9 else GOLD[3])
    for x, y, color in ((58, 90, RED), (98, 90, RED), (24, 20, SKY), (52, 10, RED), (84, 24, SKY), (112, 8, RED), (170, 14, SKY)):
        drone(five, x, y, color)
    return one, two, three, four, five


def gate():
    one, two, three, four, five = levels()
    one.box(40, 93, 140, FLOOR, METAL), one.box(52, 87, 128, 92, HULL), one.box(64, 82, 116, 86, METAL)
    lights(one, 44, 136, 96, 8, SKY)
    for x in (70, 80, 90, 100, 110):
        one.fill(x - 3, 84, x + 3, 84, SLATE)

    def half(d, side):
        for y in range(H):
            for x in range(40, 141):
                if (x - 90) * side < (0 if side > 0 else 1):
                    continue
                far = math.hypot(x - 90, y - 45)
                if 32 <= far <= 43 and y < 87:
                    light = -(x - 90) - (y - 45)
                    turn = math.degrees(math.atan2(y - 45, x - 90)) % 15
                    d.dot(x, y, BLUE if 32 <= far < 33.6 else SLATE if turn < 1.6 else HULL[0 if light > 34 and far > 39 else 1 if light > -12 else 2 if light > -44 else 3])

    half(two, -1), half(three, 1)
    for a in range(-90 - 135, 90, 45):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        for y in range(H):
            for x in range(40, 141):
                far, w = (x - 90) * c + (y - 45) * s, -(x - 90) * s + (y - 45) * c
                wide = 2.4 + (far - 35) * 0.32
                if 35 <= far <= 45 and abs(w) <= wide:
                    four.dot(x, y, GOLD[0 if w < -wide * 0.3 else 1 if w < wide * 0.4 else 2])
        four.fill(90 + 38 * c - 1, 45 + 38 * s - 1, 90 + 38 * c + 1, 45 + 38 * s + 1, RED)
    for x in (30, 150):
        four.tube(x - 4, 66, x + 4, FLOOR, HULL), four.ball(x, 61, 6, PAINT["blue"]), four.fill(x - 5, 92, x + 5, 93, GOLD[2])
    # The way through
    for y in range(H):
        for x in range(50, 131):
            far = math.hypot(x - 90, y - 45)
            if far >= 32.4 or y > 83:
                continue
            swirl = math.sin(math.atan2(y - 45, x - 90) * 3 + far * 0.34)
            five.dot(x, y, WHITE if far < 5 else ICE if far < 9 or swirl > 0.8 else MIST if swirl > 0.35 else SKY if swirl > -0.2 else AZURE if swirl > -0.7 else BLUE)
    for x, y in ((72, 32), (104, 28), (110, 58), (78, 64)):
        spark(five, x, y, 2)
    return one, two, three, four, five


def market():
    one, two, three, four, five = levels()

    def stall(d, x, tones, goods):
        d.box(x, 88, x + 20, FLOOR, WOOD), d.line(x, 74, x, 88, STONE), d.line(x + 20, 74, x + 20, 88, SLATE)
        for n in range(8):
            d.fill(x - 3 + n // 3, 80 - n, x + 23 - n // 3, 80 - n, lambda a, b: tones[1] if ((a - x) // 4) % 2 else WHITE)
        for a in range(x - 2, x + 23, 4):
            d.fill(a, 81, a + 2, 82, tones[2] if ((a - x) // 4) % 2 else PALE)
        for n, color in enumerate(goods):
            d.fill(x + 3 + n * 5, 85, x + 5 + n * 5, 87, color)

    stall(one, 12, PAINT["red"], (GOLD[1], SKY, RED)), stall(one, 38, PAINT["blue"], (RED, GOLD[0], SKY))
    stall(two, 122, PAINT["gold"], (SKY, RED, ICE)), stall(two, 148, PAINT["red"], (GOLD[1], BLUE, WHITE))
    for x, y, tones in ((64, 91, METAL), (64, 82, PAINT["blue"]), (110, 91, PAINT["gold"])):
        two.box(x, y, x + 8, y + 8, tones)
    # The hall
    three.box(68, 74, 112, FLOOR, HULL), three.dome(90, 73, 24, PAINT["blue"], 0.95)
    for n in (-14, 0, 14):
        for y in range(51, 73):
            if math.hypot(n / 24, (y - 73) / 22.8) < 0.98:
                three.dot(90 + n, y, SKY if n < 14 else NAVY)
    three.fill(66, 72, 114, 74, lambda x, y: GOLD[0 if y == 72 else 1 if x < 104 else 2])
    door(three, 90, 12, 15), three.window(72, 80, 5, 5), three.window(103, 80, 5, 5)
    three.line(90, 40, 90, 50, GRAY), three.fill(91, 41, 97, 44, RED)
    # A sign that can be seen from far away
    for x in (24, 156):
        lattice(four, x, 34, 73, 2, 5)
    for y in range(-13, 14):
        for x in range(-13, 14):
            turn = math.atan2(x, -y)
            step = 2 * math.pi / 5
            off = abs((turn + step / 2) % step - step / 2)
            edge = 5.4 / (math.sin(off) * 1.16 + math.cos(off) * 0.415)
            if math.hypot(x, y) <= edge:
                for cx in (24, 156):
                    four.dot(cx + x, 22 + y, GOLD[0 if x + y < -5 else 1 if x + y < 5 else 2])
    # Lanterns, and ships from everywhere
    for a, b, low in ((24, 90, 58), (90, 156, 58)):
        for n in range(b - a + 1):
            t = n / (b - a)
            y = 38 + 4 * (low - 40) * t * (1 - t) * 0.62
            five.dot(a + n, y, STONE)
            if n % 9 == 4:
                five.fill(a + n - 1, y + 1, a + n + 1, y + 3, (RED, GOLD[1], SKY)[(n // 9) % 3]), five.dot(a + n - 1, y + 1, WHITE)
    ship(five, 60, 12, 1), ship(five, 104, 22, -1, trim=BLUE), ship(five, 126, 6, -1), ship(five, 92, 5, 1, trim=GOLD[1])
    return one, two, three, four, five


ALL = [telescope, elevator, shipyard, reactor, station, hangar, gate, market]

if __name__ == "__main__":
    here = Path(__file__).parent
    sheet = Image.new("RGBA", (W * len(ALL), H * LEVELS))
    rows = []
    for i, project in enumerate(ALL):
        for level, drawing in enumerate(project()):
            sheet.paste(drawing.image, (i * W, level * H))
            _, top, _, bottom = drawing.image.getbbox()
            rows.append([top, bottom])
    colors = sheet.getcolors(4096)
    assert len(colors) <= 256, len(colors)
    sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(here / "projects.png", optimize=True)
    (here / "projects.json").write_text(json.dumps([rows[i : i + LEVELS] for i in range(0, len(rows), LEVELS)]) + "\n")
    print("projects", sheet.size, len(colors), "colors")
