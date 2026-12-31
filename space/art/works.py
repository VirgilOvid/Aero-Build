"""Draws the outposts that work (../works.mjs) into two pictures.

    python space/art/works.py        (needs Pillow)

works.png has a row for each place, in the order of WORKS, with its three machines beside
each other, 48 by 64 pixels each. worklands.png has the ground of each place below each
other, 360 by 84 pixels, with a dark sky above, and its mirror image to the right. So it can
be repeated for wide windows without a seam. The helpers come from outposts.py. The
light comes from the top left, as everywhere.
"""
import math
import random
from pathlib import Path

from PIL import Image

from draw import AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE, noise
from outposts import BLACK, DARK, GOLD, H, HIGH, HULL, METAL, PAINT, W, WIDE, Drawing, dish, garden, ground

HERE = Path(__file__).parent
GLOW = [WHITE, GOLD[0], GOLD[1], RED]
BRICK = [(255, 150, 140), EMBER, RUST, WINE]
FROST = [WHITE, ICE, MIST, SKY]
WOOD = [(196, 140, 96), (150, 98, 62), (108, 68, 42), (70, 42, 26)]


def lattice(d, cx, top, base, narrow, wide, tones=METAL):
    """A tower of thin beams."""
    for y in range(top, base + 1):
        half = narrow + (wide - narrow) * (y - top) / (base - top)
        d.dot(cx - half, y, tones[0]), d.dot(cx + half, y, tones[2])
        if (y - top) % 8 == 0:
            d.fill(cx - half, y, cx + half, y, tones[1])
        step = ((y - top) % 8) / 8
        d.dot(cx - half + 2 * half * step, y, tones[3]), d.dot(cx + half - 2 * half * step, y, tones[2])


def smoke(d, cx, top, seed, high=13, tones=(PALE, GRAY, WHITE)):
    rnd = random.Random(seed)
    for _ in range(high * 2):
        y = top - rnd.uniform(0, high)
        d.dot(cx + rnd.uniform(-2, 2) + (top - y) * 0.4, y, rnd.choice(tones))


def wheel(d, cx, cy, r, tire=COAL, hub=PALE):
    for y in range(math.floor(cy - r), math.ceil(cy + r) + 1):
        for x in range(math.floor(cx - r), math.ceil(cx + r) + 1):
            far = math.hypot(x - cx, y - cy)
            if far <= r + 0.2:
                d.dot(x, y, hub if far < r * 0.4 else SLATE if far > r - 1 and x + y < cx + cy else tire)


def ring(d, cx, cy, r, thick, tones, flat=1.0):
    for y in range(math.floor(cy - r), math.ceil(cy + r) + 1):
        for x in range(math.floor(cx - r), math.ceil(cx + r) + 1):
            far = math.hypot(x - cx, (y - cy) / flat)
            if r - thick <= far <= r:
                light = -(x - cx) - (y - cy)
                d.dot(x, y, tones[0 if light > r * 0.7 else 1 if light > -r * 0.2 else 2 if light > -r else 3])


# The Moon
def drill():
    d = Drawing()
    lattice(d, 23, 9, 58, 2, 13)
    d.fill(20, 6, 26, 9, lambda x, y: PAINT["red"][0 if y == 6 else 1 if x < 24 else 2]), d.lamp(23, 3)
    d.tube(21, 24, 25, 31, PAINT["blue"])
    d.tube(22, 32, 24, 50, METAL)
    for y in range(51, 62):
        half = 3.4 * (62 - y) / 11 + 0.4
        d.fill(23 - half, y, 23 + half, y, lambda x, b, y=y: GOLD[(int(x) + y) % 3])
    d.fill(6, 57, 40, 59, lambda x, y: HULL[0 if y == 57 else 1 if x < 28 else 2])
    d.box(32, 47, 41, 56, HULL), d.window(34, 49, 4, 3), d.fill(32, 54, 41, 54, RED)
    for x in (8, 37):
        d.fill(x, 60, x + 2, 62, STONE)
    for x, y in ((16, 61), (18, 62), (28, 61), (30, 62), (14, 62), (21, 62), (26, 62)):
        d.fill(x, y, x + 1, y, PALE)
    d.shade(5, 42)
    return d


def smelter():
    d = Drawing()
    smoke(d, 34, 13, 5)
    d.tube(30, 14, 38, 44, HULL, wide_top=6)
    d.fill(30, 18, 38, 20, lambda x, y: PAINT["red"][1 if x < 35 else 2])
    d.box(5, 36, 42, 62, METAL)
    for x in range(8, 41, 6):
        d.dot(x, 38, SLATE), d.dot(x, 60, SLATE)
    # Its mouth
    for y in range(44, 62):
        for x in range(9, 28):
            far = math.hypot((x - 18) / 9, (y - 56) / 11) if y < 56 else abs(x - 18) / 9
            if far <= 1:
                d.dot(x, y, SLATE if far > 0.86 else GLOW[3] if far > 0.66 else GLOW[2] if far > 0.42 else GLOW[1] if far > 0.2 else GLOW[0])
    d.box(31, 47, 39, 56, HULL), d.fill(33, 49, 37, 50, RED), d.fill(33, 52, 35, 53, BLUE)
    d.shade(4, 43)
    return d


def workshop():
    d = Drawing()
    d.dome(24, 62, 20, HULL, 1.45)
    for n in (-13, 0, 13):
        for y in range(34, 62):
            if math.hypot(n / 20, (y - 62) / 29) < 1:
                d.dot(24 + n, y, GRAY)
    d.fill(12, 44, 36, 62, SLATE)
    d.fill(13, 45, 35, 62, NIGHT)
    d.fill(13, 45, 35, 49, lambda x, y: METAL[1 if y % 2 else 2])
    # Half a ship inside
    d.tube(19, 53, 27, 62, PAINT["red"], wide_top=3), d.fill(18, 60, 28, 62, lambda x, y: METAL[1 if x < 25 else 2])
    d.line(31, 50, 31, 57, GOLD[1]), d.dot(31, 58, GOLD[0])
    # A cog above the door
    for n in range(8):
        turn = math.tau * n / 8
        d.fill(24 + 5 * math.cos(turn) - 0.5, 36 + 5 * math.sin(turn) - 0.5, 24 + 5 * math.cos(turn) + 0.5, 36 + 5 * math.sin(turn) + 0.5, BLUE)
    ring(d, 24, 36, 4.4, 2.2, PAINT["blue"])
    d.shade(4, 44)
    return d


# Mars
def rovers():
    d = Drawing()

    def rover(x, base, tones, high):
        for n in (3, 11, 19):
            wheel(d, x + n, base - 3, 3.4)
        d.fill(x + 1, base - 9, x + 21, base - 7, lambda a, b: METAL[0 if b == base - 9 else 2])
        d.box(x + 2, base - 15, x + 16, base - 10, HULL), d.fill(x + 2, base - 12, x + 16, base - 11, lambda a, b: tones[1 if a < x + 11 else 2])
        d.line(x + 18, base - 10 - high, x + 18, base - 10, PALE)
        d.box(x + 15, base - 14 - high, x + 22, base - 10 - high, HULL), d.window(x + 19, base - 13 - high, 2, 2)

    for n in range(9):
        d.line(4 + n * 2, 38 - n // 3, 13 + n * 2, 36 - n // 3, AZURE if n % 3 else NAVY)
    rover(3, 52, PAINT["blue"], 9)
    rover(21, 62, PAINT["red"], 13)
    d.shade(20, 44)
    return d


def brickworks():
    d = Drawing()
    smoke(d, 13, 11, 9, 10)
    d.tube(9, 12, 17, 60, BRICK, wide_top=6)
    for y in range(15, 60, 4):
        d.fill(9, y, 17, y, lambda x, y: WINE if d.image.getpixel((int(x), int(y)))[3] else None)
    d.dome(26, 62, 15, BRICK, 1.35)
    for y in range(44, 62, 4):
        for x in range(12 + (y // 4 % 2) * 3, 41, 6):
            if math.hypot((x - 26) / 15, (y - 62) / 20) < 0.96:
                d.fill(x, y, x + 3, y, WINE)
    for y in range(52, 63):
        for x in range(21, 32):
            if y >= 57 or math.hypot((x - 26) / 5, (y - 57) / 5) <= 1:
                d.dot(x, y, GLOW[1 if y > 59 else 2 if y > 55 else 3])
    # Bricks for the next house
    for row in range(4):
        for n in range(3 - row // 2):
            x = 33 + n * 5 + (row % 2) * 2
            d.box(x, 59 - row * 4, x + 4, 62 - row * 4, BRICK)
    d.shade(8, 47)
    return d


# The asteroid belt
def harpoon():
    d = Drawing()
    # What it caught
    for y in range(2, 20):
        for x in range(28, 48):
            far = math.hypot((x - 38) / 9, (y - 11) / 7.5) + 0.13 * math.sin(x * 1.7) + 0.1 * math.sin(y * 2.1)
            if far <= 1:
                light = -(x - 38) - (y - 11)
                d.dot(x, y, METAL[0 if light > 9 else 1 if light > 2 else 2 if light > -6 else 3])
    for x, y in ((34, 9), (40, 13), (37, 15)):
        d.fill(x, y, x + 1, y, COAL)
    d.fill(40, 8, 41, 9, RED), d.dot(36, 12, RED)
    d.line(20, 37, 33, 15, PALE), d.line(31, 18, 34, 18, WHITE), d.line(31, 18, 31, 14, WHITE)
    # The cannon
    for n in range(14):
        cx, cy = 9 + n * 0.95, 49 - n * 1.05
        d.fill(cx - 1, cy - 3, cx + 4, cy + 1, lambda x, y, n=n: PAINT["blue"][1] if n in (3, 4, 11, 12) else HULL[0 if y < cy - 1 else 1 if y < cy else 2])
    wheel(d, 15, 48, 6, SLATE, RED)
    d.line(15, 52, 8, 62, GRAY, 2), d.line(16, 52, 24, 62, STONE, 2), d.line(15, 52, 15, 62, PALE, 2)
    d.tube(29, 46, 41, 62, DARK), d.fill(29, 49, 41, 50, lambda x, y: GOLD[1 if x < 37 else 2]), d.fill(29, 57, 41, 58, lambda x, y: GOLD[1 if x < 37 else 2])
    d.shade(5, 43)
    return d


def crusher():
    d = Drawing()
    rnd = random.Random(4)
    for _ in range(9):
        x, y = rnd.uniform(9, 24), rnd.uniform(12, 20)
        d.box(x, y, x + 3, y + 3, METAL)
    # The funnel, and two rollers with teeth
    for y in range(20, 36):
        half = 13 - (y - 20) * 0.45
        d.fill(17 - half, y, 17 + half, y, lambda x, y, half=half: PAINT["red"][0 if x < 17 - half + 2 else 1 if x < 20 else 2] if y > 21 else HULL[0])
    d.box(6, 36, 29, 58, HULL), d.fill(9, 39, 26, 50, NIGHT)
    for cx in (13, 22):
        wheel(d, cx, 45, 4.4, STONE, RED)
        for n in range(8):
            d.dot(cx + 5 * math.cos(math.tau * n / 8), 45 + 5 * math.sin(math.tau * n / 8), PALE)
    # The belt
    for n in range(22):
        d.fill(27 + n * 0.8, 58 - n * 0.7, 28 + n * 0.8, 60 - n * 0.7, lambda x, y: SLATE)
        d.dot(27 + n * 0.8, 57 - n * 0.7, PALE)
        if n % 6 == 1:
            d.fill(27 + n * 0.8, 54 - n * 0.7, 29 + n * 0.8, 56 - n * 0.7, GOLD[1 if n % 12 == 1 else 0])
    d.line(41, 48, 41, 62, STONE, 2), d.line(33, 56, 33, 62, STONE, 2)
    for x in (7, 26):
        d.fill(x, 59, x + 2, 62, STONE)
    d.shade(5, 44)
    return d


def foundry():
    d = Drawing()
    for left, seed in ((9, 2), (19, 6)):
        smoke(d, left + 3, 10, seed, 9, (GRAY, STONE, PALE))
        d.tube(left, 11, left + 6, 36, DARK), d.fill(left, 14, left + 6, 15, lambda x, y: RED)
    d.box(4, 32, 34, 62, METAL)
    for n in range(4):
        d.line(4 + n * 8, 32, 4 + n * 8 + 6, 27, PALE), d.fill(4 + n * 8 + 5, 28, 4 + n * 8 + 6, 32, BLUE)
    d.fill(8, 38, 30, 41, lambda x, y: GOLD[1] if int(x) % 6 else SLATE)
    # The ladle pours
    d.line(38, 24, 38, 34, GRAY), d.fill(30, 24, 44, 25, lambda x, y: PALE if y == 24 else STONE)
    d.fill(33, 35, 43, 42, lambda x, y: DARK[0 if x < 35 else 1 if x < 40 else 2]), d.fill(34, 34, 42, 35, GLOW[1])
    d.line(33, 38, 33, 55, GLOW[1], 2), d.dot(33, 45, WHITE), d.dot(34, 51, WHITE)
    d.fill(28, 55, 45, 62, lambda x, y: DARK[1 if x < 40 else 2]), d.fill(30, 55, 43, 57, lambda x, y: GLOW[2 if (x + y) % 3 else 1])
    d.fill(11, 48, 20, 62, SLATE), d.fill(12, 49, 19, 62, GLOW[3]), d.fill(13, 53, 18, 62, GLOW[2])
    d.shade(3, 46)
    return d


# Jupiter
def balloon():
    d = Drawing()
    for y in range(2, 37):
        for x in range(5, 44):
            dx, dy = (x - 24) / 18, (y - 19) / 17
            if dx * dx + dy * dy <= 1:
                side = dx / max(0.2, math.sqrt(1 - dy * dy))
                tones = PAINT["red"] if int((side + 1) * 3.5) % 2 else HULL
                light = -0.6 * dx - 0.5 * dy + 0.6 * math.sqrt(1 - dx * dx - dy * dy)
                d.dot(x, y, tones[0 if light > 0.8 else 1 if light > 0.35 else 2 if light > 0 else 3])
    for x, to in ((13, 19), (20, 22), (28, 26), (35, 29)):
        d.line(x, 34 if 15 < x < 32 else 30, to, 47, GRAY)
    d.box(18, 47, 30, 54, HULL), d.window(20, 49, 3, 3), d.window(25, 49, 3, 3), d.fill(18, 53, 30, 53, RED)
    d.line(24, 55, 24, 62, PALE), d.box(17, 60, 31, 62, METAL)
    d.shade(16, 32)
    return d


def gasworks():
    d = Drawing()
    d.ball(15, 38, 12.5, HULL), d.ball(36, 46, 9.5, PAINT["blue"])
    d.fill(3, 37, 27, 39, lambda x, y: PAINT["red"][1 if x < 18 else 2] if math.hypot(x - 15, y - 38) < 12.4 else None)
    for x in (5, 14, 24):
        d.line(x, 48, x, 62, STONE, 2)
    for x in (30, 41):
        d.line(x, 53, x, 62, STONE, 2)
    d.line(15, 25, 15, 18, PALE, 2), d.line(15, 18, 36, 18, PALE), d.line(15, 19, 36, 19, STONE), d.line(36, 18, 36, 36, GRAY, 2)
    d.ball(26, 18, 2.6, PAINT["red"])
    d.tube(41, 6, 44, 60, METAL), d.fill(41, 3, 43, 5, GLOW[2]), d.dot(42, 1, GLOW[1]), d.dot(42, 2, GLOW[0]), d.dot(41, 2, RED)
    d.fill(2, 60, 46, 62, lambda x, y: METAL[1 if y == 60 else 2])
    d.shade(2, 46)
    return d


def scoop():
    d = Drawing()
    # A trumpet that breathes in clouds
    for n in range(30):
        x = 4 + n
        half = 3.5 + 15 * (1 - n / 29) ** 2.2
        for y in range(math.floor(26 - half), math.ceil(26 + half) + 1):
            side = (y - 26) / half
            if abs(side) <= 1:
                d.dot(x, y, NIGHT if n < 2 and abs(side) < 0.86 else (WHITE if n < 3 else PAINT["blue"][0 if side < -0.5 else 1 if side < 0.2 else 2 if side < 0.7 else 3] if n % 9 < 2 else HULL[0 if side < -0.4 else 1 if side < 0.2 else 2 if side < 0.7 else 3]))
    for x, y in ((1, 17), (0, 25), (2, 31), (1, 36), (3, 22)):
        d.fill(x, y, x + 3, y, (255, 200, 190))
    d.tube(33, 20, 43, 46, HULL), d.dome(38, 20, 5, PAINT["red"], 0.8)
    d.fill(33, 30, 43, 32, lambda x, y: PAINT["red"][1 if x < 40 else 2]), d.window(37, 36, 3, 4)
    d.line(16, 34, 12, 61, STONE, 2), d.line(22, 31, 26, 61, GRAY, 2), d.line(12, 52, 25, 52, SLATE)
    d.tube(34, 47, 42, 60, DARK), d.fill(8, 60, 45, 62, lambda x, y: METAL[0 if y == 60 else 2])
    d.shade(8, 45)
    return d


# Saturn
def cutter():
    d = Drawing()
    # Blocks of ice, one of them half cut
    d.box(26, 44, 45, 62, FROST), d.box(29, 32, 42, 43, FROST)
    for x, y in ((31, 36), (30, 49), (38, 53), (36, 34), (42, 48)):
        d.line(x, y + 3, x + 3, y, WHITE)
    d.fill(35, 32, 35, 38, NAVY)
    d.box(3, 46, 19, 58, HULL), d.window(6, 48, 5, 4), d.fill(3, 55, 19, 56, lambda x, y: PAINT["red"][1 if x < 14 else 2])
    for x in (7, 16):
        wheel(d, x, 59, 3.4)
    d.line(12, 45, 20, 22, GRAY, 3), d.line(21, 21, 33, 25, PALE, 2), d.line(21, 22, 33, 26, STONE, 2)
    wheel(d, 35, 26, 8, PALE, RED)
    for n in range(14):
        d.dot(35 + 9 * math.cos(math.tau * n / 14), 26 + 9 * math.sin(math.tau * n / 14), WHITE)
    for x, y in ((40, 36), (44, 32), (43, 38), (46, 28)):
        d.dot(x, y, ICE)
    d.shade(3, 45)
    return d


def ringmill():
    d = Drawing()
    d.box(27, 26, 44, 62, HULL)
    for n in range(10):
        d.fill(26 + n * 0.95, 25 - n, 45 - n * 0.95, 25 - n, lambda x, y: PAINT["blue"][0 if x < 33 else 1 if x < 39 else 2])
    d.window(35, 34, 4, 4), d.window(35, 44, 4, 4), d.fill(37, 53, 42, 62, SLATE), d.fill(38, 54, 41, 62, MIST)
    # The wheel that the rings turn
    ring(d, 18, 42, 16.5, 2.6, METAL), ring(d, 18, 42, 11, 1.4, DARK)
    for n in range(12):
        turn = math.tau * n / 12
        d.line(18, 42, 18 + 14 * math.cos(turn), 42 + 14 * math.sin(turn), STONE)
        d.fill(18 + 16 * math.cos(turn) - 1, 42 + 16 * math.sin(turn) - 1, 18 + 16 * math.cos(turn) + 1, 42 + 16 * math.sin(turn) + 1, RED if n % 2 else WHITE)
    d.ball(18, 42, 3, PAINT["gold"])
    rnd = random.Random(8)
    for _ in range(22):
        d.dot(rnd.uniform(0, 34), 60 + rnd.uniform(-1.5, 2), rnd.choice(FROST))
    d.shade(27, 45)
    return d


def laboratory():
    d = Drawing()
    # A flask as tall as a house
    d.fill(20, 6, 28, 8, lambda x, y: HULL[0 if x < 23 else 1])
    for y in range(9, 59):
        half = 3.2 if y < 24 else min(17, 3.2 + (y - 24) * 0.55)
        if y > 54:
            half -= (y - 54) * 1.1
        for x in range(math.ceil(24 - half), math.floor(24 + half) + 1):
            edge = abs(x - 24) > half - 1.4 or y > 56
            wave = y > 37 + 1.2 * math.sin(x * 0.7)
            d.dot(x, y, (WHITE if x < 24 else MIST) if edge else (PAINT["red"][0 if y < 41 else 1 if x < 28 else 2] if wave else NIGHT))
    for x, y, r in ((18, 47, 1.6), (27, 44, 1.2), (31, 51, 1.8), (22, 53, 1), (25, 33, 1.3), (23, 28, 0.9), (25, 18, 0.9)):
        ring(d, x, y, r + 0.6, 1.2, [WHITE, WHITE, (255, 200, 190), (255, 170, 160)])
    d.line(15, 46, 19, 35, WHITE)
    d.fill(5, 59, 43, 62, lambda x, y: HULL[0 if y == 59 else 1 if x < 28 else 2]), d.fill(5, 61, 43, 61, BLUE)
    d.shade(5, 43)
    return d


# Uranus
def pump():
    d = Drawing()
    d.line(22, 26, 14, 60, PALE, 2), d.line(22, 26, 32, 60, STONE, 2), d.line(18, 44, 27, 44, GRAY)
    for n in range(35):
        x, y = 5 + n, 20 + n * 0.32
        d.fill(x, y, x, y + 3, lambda a, b, y=y: PAINT["blue"][0 if b < y + 1 else 1 if b < y + 2.5 else 2])
    d.fill(3, 15, 8, 29, lambda x, y: PAINT["red"][0 if x < 5 else 1 if x < 7 else 2])
    d.line(4, 30, 4, 58, PALE), d.box(1, 57, 8, 62, DARK)
    wheel(d, 40, 34, 4.6, STONE, GOLD[1]), d.line(40, 38, 40, 48, GRAY, 2)
    d.box(33, 47, 45, 60, HULL), d.window(36, 50, 3, 3), d.fill(33, 56, 45, 57, BLUE)
    d.ball(22, 26, 2.5, PAINT["gold"])
    d.fill(9, 60, 46, 62, lambda x, y: METAL[0 if y == 60 else 2])
    d.shade(1, 46)
    return d


def bottling():
    d = Drawing()

    def bottle(x, base, tones, high=17):
        d.fill(x + 2, base - high, x + 4, base - high + 1, GOLD[1])
        d.fill(x + 2, base - high + 2, x + 4, base - high + 5, lambda a, b: tones[0 if a < x + 3 else 1])
        d.tube(x, base - high + 6, x + 6, base, tones), d.fill(x, base - 7, x + 6, base - 4, lambda a, b: WHITE if a < x + 4 else PALE)

    # One on the roof, for everybody to see
    bottle(19, 27, PAINT["blue"], 25)
    d.box(3, 28, 45, 62, HULL), d.fill(3, 31, 45, 32, lambda x, y: PAINT["red"][1 if x < 30 else 2])
    d.fill(6, 36, 42, 56, NIGHT)
    for i, x in enumerate((8, 17, 26, 35)):
        bottle(x, 53, PAINT["blue"] if i % 2 == 0 else FROST, 15)
    d.fill(6, 54, 42, 56, lambda x, y: SLATE if y > 54 else (PALE if int(x) % 4 else STONE))
    d.fill(3, 58, 45, 62, lambda x, y: METAL[1 if x < 30 else 2])
    d.shade(3, 45)
    return d


def batteries():
    d = Drawing()
    for x, top, full in ((3, 26, 0.95), (18, 16, 0.7), (33, 30, 0.45)):
        d.fill(x + 4, top - 4, x + 8, top - 1, lambda a, b, x=x: METAL[0 if a < x + 6 else 2])
        d.tube(x, top, x + 12, 59, DARK), d.fill(x, top, x + 12, top + 1, lambda a, b, x=x: METAL[1 if a < x + 8 else 2])
        d.fill(x + 3, top + 5, x + 9, 55, NIGHT)
        cells = (51 - top) // 5
        for n in range(cells):
            if n < full * cells:
                y = 54 - n * 5
                d.fill(x + 3, y - 3, x + 9, y, lambda a, b, x=x, y=y: PAINT["blue"][0 if a < x + 5 or b == y - 3 else 1])
    d.line(9, 21, 24, 10, GOLD[1]), d.line(24, 11, 39, 25, GOLD[2]), d.lamp(24, 8, GOLD[0])
    # A bolt on the large one
    for a, b, c, e in ((26, 27, 22, 35), (22, 35, 26, 35), (26, 35, 22, 44)):
        d.line(a, b, c, e, WHITE, 2)
    d.fill(2, 60, 46, 62, lambda x, y: METAL[0 if y == 60 else 2])
    d.shade(2, 46)
    return d


# Neptune
def kites():
    d = Drawing()

    def kite(cx, cy, r, tones, to):
        for y in range(cy - r, cy + round(r * 1.4) + 1):
            half = r * 0.8 * (1 - abs(y - cy) / (r if y < cy else r * 1.4))
            for x in range(math.ceil(cx - half), math.floor(cx + half) + 1):
                d.dot(x, y, tones[0 if x < cx and y < cy else 1 if x < cx or y < cy else 2])
        d.line(cx, cy - r, cx, cy + r * 1.4, WHITE)
        d.line(cx, cy + r * 1.4, *to, GRAY)
        for n in range(3):
            d.fill(cx - 4 - n * 3, cy + r + n * 4, cx - 3 - n * 3, cy + r + 1 + n * 4, tones[n % 2])

    kite(13, 14, 11, PAINT["red"], (25, 52)), kite(35, 11, 9, PAINT["blue"], (27, 52)), kite(24, 28, 6, PAINT["gold"], (26, 52))
    d.tube(21, 50, 31, 59, HULL), d.fill(21, 53, 31, 54, lambda x, y: RED), wheel(d, 26, 51, 3, STONE, GOLD[1])
    d.fill(13, 60, 39, 62, lambda x, y: METAL[0 if y == 60 else 2])
    d.shade(13, 39)
    return d


def compressor():
    d = Drawing()
    # A lying tank
    for x in range(3, 38):
        half = 9.5 if 6 < x < 34 else 9.5 - 0.45 * max(0, 7 - x, x - 33) ** 1.4
        for y in range(math.floor(46 - half), math.ceil(46 + half) + 1):
            side = (y - 46) / half
            if abs(side) <= 1:
                d.dot(x, y, (PAINT["red"] if x in (11, 12, 28, 29) else HULL)[0 if side < -0.45 else 1 if side < 0.15 else 2 if side < 0.7 else 3])
    d.fill(15, 42, 25, 48, BLUE), d.fill(16, 43, 24, 47, NIGHT), d.line(20, 47, 23, 43, RED), d.dot(20, 47, WHITE)
    # A fan that pushes the wind in
    ring(d, 19, 22, 13.5, 2, METAL)
    for n in range(5):
        turn = math.tau * n / 5 - 0.4
        for r in range(2, 11):
            for w in (-0.24, 0, 0.24):
                d.dot(19 + r * math.cos(turn + w), 22 + r * math.sin(turn + w), PAINT["blue"][0 if w < 0 else 1 if w == 0 else 2])
    d.ball(19, 22, 2.4, PAINT["gold"]), d.fill(17, 35, 21, 37, lambda x, y: METAL[1 if x < 20 else 2])
    d.tube(39, 30, 44, 59, DARK), d.line(36, 46, 39, 46, PALE), d.fill(39, 33, 44, 34, GOLD[1]), d.lamp(41, 27)
    for x in (8, 29):
        d.fill(x, 56, x + 3, 60, STONE)
    d.fill(3, 60, 46, 62, lambda x, y: METAL[0 if y == 60 else 2])
    d.shade(3, 46)
    return d


def windfarm():
    d = Drawing()
    for cx, cy, r, turn in ((36, 24, 13, 0.9), (9, 28, 10, 0.2), (22, 14, 14, -0.5)):
        for y in range(cy, 62):
            half = 0.8 + (y - cy) * 0.03
            d.fill(cx - half, y, cx + half, y, lambda x, y, cx=cx: HULL[0 if x < cx else 2])
        for n in range(3):
            a = turn + math.tau * n / 3
            for s in range(1, r + 1):
                wide = 1 if s > r * 0.6 else 2
                for w in range(wide):
                    d.dot(cx + s * math.cos(a) - w * math.sin(a), cy + s * math.sin(a) + w * math.cos(a), RED if s > r - 3 else WHITE if w == 0 else GRAY)
        d.ball(cx, cy, 1.8, PAINT["blue"])
    d.box(26, 54, 34, 62, HULL), d.window(28, 56, 2, 3)
    d.fill(3, 61, 45, 62, lambda x, y: METAL[1 if y == 61 else 2])
    d.shade(3, 45)
    return d


# Pluto
def sled():
    d = Drawing()
    d.line(5, 59, 40, 59, PALE), d.line(5, 60, 41, 60, STONE), d.line(40, 59, 45, 53, PALE), d.line(41, 60, 46, 54, STONE)
    for x in (10, 22, 34):
        d.line(x, 54, x, 58, GRAY, 2)
    d.fill(5, 51, 39, 53, lambda x, y: WOOD[0 if y == 51 else 1 if x < 26 else 2])
    d.box(7, 38, 19, 50, FROST), d.box(21, 36, 35, 50, WOOD), d.box(12, 25, 25, 37, HULL)
    d.fill(12, 30, 25, 32, lambda x, y: PAINT["red"][1 if x < 21 else 2]), d.fill(18, 25, 19, 37, RED)
    for x in (24, 31):
        d.fill(x, 36, x, 50, WOOD[3])
    d.line(8, 48, 12, 41, WHITE)
    # A lamp and a flag at the back
    d.line(37, 30, 37, 50, GRAY), d.fill(37, 30, 44, 34, lambda x, y: BLUE if y % 2 else SKY), d.lamp(37, 28, GOLD[0])
    rnd = random.Random(12)
    for _ in range(16):
        d.dot(rnd.uniform(1, 47), rnd.uniform(60, 62), rnd.choice(FROST))
    return d


def kiln():
    d = Drawing()
    smoke(d, 24, 14, 13, 11)
    d.tube(20, 14, 28, 30, BRICK, wide_top=6), d.fill(20, 16, 28, 17, lambda x, y: WHITE if x < 25 else PALE)
    d.dome(24, 62, 19, [PALE, GRAY, STONE, SLATE], 1.75)
    for y in range(32, 62, 5):
        for x in range(6 + (y // 5 % 2) * 4, 44, 8):
            if math.hypot((x - 24) / 19, (y - 62) / 33) < 0.94:
                d.fill(x, y, x + 5, y, SLATE), d.dot(x + 6, y + 2, SLATE)
    for y in range(44, 63):
        for x in range(15, 34):
            far = math.hypot((x - 24) / 9, (y - 54) / 10) if y < 54 else abs(x - 24) / 9
            if far <= 1:
                d.dot(x, y, BRICK[1] if far > 0.8 else GLOW[3] if far > 0.6 else GLOW[2] if far > 0.36 else GLOW[1] if far > 0.15 else GLOW[0])
    # Snow that hasn't melted
    d.fill(8, 60, 13, 62, WHITE), d.fill(36, 60, 42, 62, ICE)
    d.shade(5, 43)
    return d


def coldstore():
    d = Drawing()
    d.dome(22, 62, 20, FROST, 1.5)
    for y in range(35, 62, 6):
        for x in range(2 + (y // 6 % 2) * 5, 43, 10):
            if math.hypot((x - 22) / 20, (y - 62) / 30) < 0.95 and math.hypot((x + 8 - 22) / 20, (y - 62) / 30) < 0.95:
                d.fill(x, y, x + 8, y, SKY), d.fill(x + 9, y, x + 9, y + 5, SKY)
    d.fill(13, 45, 31, 62, NAVY), d.fill(14, 46, 30, 62, BLUE), d.fill(14, 46, 30, 46, SKY), d.fill(27, 54, 28, 57, GOLD[1])
    # A snowflake on the door
    for n in range(6):
        turn = math.tau * n / 6 + math.pi / 6
        d.line(21, 54, 21 + 5 * math.cos(turn), 54 + 5 * math.sin(turn), WHITE)
    d.box(36, 40, 45, 62, HULL)
    ring(d, 40.5, 47, 3.6, 1.4, DARK), d.fill(38, 55, 43, 55, STONE), d.fill(38, 58, 43, 58, STONE)
    d.line(22, 22, 22, 31, GRAY), d.lamp(22, 20, SKY)
    d.shade(2, 46)
    return d


# Voyager 1
def museum():
    d = Drawing()
    for n in range(12):
        d.fill(24 - 20 * (n + 1) / 12, 16 + n, 24 + 20 * (n + 1) / 12, 16 + n, lambda x, y: HULL[0 if x < 24 - 20 * (n + 1) / 12 + 2 else 1 if x < 30 else 2])
    # The golden record
    d.ball(24, 23, 4.2, PAINT["gold"]), d.dot(24, 23, GOLD[3])
    d.fill(3, 28, 45, 31, lambda x, y: HULL[0 if y == 28 else 1 if x < 30 else 2]), d.fill(3, 30, 45, 30, BLUE)
    d.fill(6, 32, 42, 56, NIGHT)
    d.fill(19, 40, 29, 56, SLATE), d.fill(20, 41, 28, 56, GOLD[1]), d.fill(20, 41, 24, 56, GOLD[0]), d.fill(24, 41, 24, 56, GOLD[3])
    for x in (6, 13, 31, 38):
        d.tube(x, 32, x + 4, 56, HULL)
    for n in range(3):
        d.fill(4 - n, 57 + n * 2, 44 + n, 58 + n * 2, lambda x, y: HULL[1 if y % 2 else 2])
    d.line(24, 6, 24, 15, GRAY), d.fill(25, 6, 32, 10, lambda x, y: RED if y < 9 else EMBER)
    d.shade(2, 46)
    return d


def giftshop():
    d = Drawing()
    d.box(5, 30, 43, 62, HULL)
    for x in range(3, 46):
        for y in range(34, 42):
            if y < 40 or (x // 5 * 5 + 2 - x) ** 2 + (y - 39) ** 2 < 8:
                d.dot(x, y, (PAINT["red"] if x // 5 % 2 else HULL)[1 if y < 40 else 2])
    d.fill(8, 45, 26, 56, NAVY), d.fill(9, 46, 25, 55, NIGHT)
    # In the window: a planet, a small ship and a star
    d.ball(13, 52, 3, PAINT["red"]), d.fill(9, 52, 17, 52, GOLD[1]), d.tube(18, 48, 20, 55, PAINT["blue"], wide_top=1)
    d.dot(23, 50, GOLD[0]), d.fill(22, 51, 24, 51, GOLD[1]), d.dot(23, 52, GOLD[1])
    d.fill(30, 45, 39, 62, SLATE), d.fill(31, 46, 38, 62, MIST), d.fill(31, 46, 34, 53, ICE), d.dot(37, 55, GOLD[1])
    # The sign: a mug
    d.fill(14, 12, 34, 28, lambda x, y: PAINT["blue"][0 if y == 12 or x == 14 else 1 if x < 31 else 2]), d.line(18, 28, 18, 30, STONE), d.line(30, 28, 30, 30, STONE)
    d.fill(19, 17, 26, 25, WHITE), d.fill(27, 19, 29, 19, WHITE), d.fill(29, 19, 29, 23, WHITE), d.fill(27, 23, 29, 23, WHITE), d.fill(21, 20, 24, 21, RED)
    d.fill(5, 58, 28, 59, lambda x, y: BLUE)
    d.shade(4, 44)
    return d


# The Oort cloud
def net():
    d = Drawing()
    d.line(6, 6, 9, 61, PALE, 2), d.line(41, 6, 38, 61, STONE, 2)
    sag = lambda x: 8 * math.sin(math.pi * (x - 7) / 34)
    for row in range(8):
        for x in range(8, 41):
            d.dot(x, 9 + row * 5 + sag(x) * (0.4 + row * 0.12), MIST if (x + row) % 5 else WHITE)
    for n in range(9):
        x = 8 + n * 4
        for y in range(9, 45):
            d.dot(x + (y - 9) * (24 - x) * 0.006, y + sag(x) * (0.4 + (y - 9) / 42), SKY if y % 3 else MIST)
    # The catch
    for n in range(20):
        half = 0.5 + n * 0.16
        d.fill(37 - n, 12 + n * 0.7 - half, 37 - n, 12 + n * 0.7 + half, lambda x, y, n=n: (ICE if n > 12 else SKY if n > 6 else BLUE) if (x + int(y)) % 2 or n > 9 else None)
    d.ball(16, 27, 5.4, FROST), d.dot(14, 29, SKY), d.dot(18, 25, MIST)
    d.lamp(6, 3), d.lamp(42, 3, SKY)
    d.box(3, 56, 14, 62, HULL), d.box(34, 56, 44, 62, HULL), d.fill(3, 59, 14, 59, RED), d.fill(34, 59, 44, 59, BLUE)
    d.shade(3, 44)
    return d


def snowplow():
    d = Drawing()
    d.box(18, 32, 36, 52, PAINT["red"]), d.box(18, 26, 31, 40, HULL), d.window(20, 29, 8, 7), d.line(20, 35, 25, 29, WHITE)
    d.box(34, 38, 45, 52, METAL), d.lamp(24, 22, GOLD[0]), d.fill(23, 24, 26, 25, STONE)
    for x in range(36, 45, 3):
        d.fill(x, 41, x, 49, SLATE)
    # Tracks
    d.fill(17, 53, 45, 61, lambda x, y: COAL if (x - 17) * (45 - x) * (y - 52) * (62 - y) > 60 else None)
    for x in (21, 28, 35, 41):
        wheel(d, x, 57, 2.6, STONE, PALE)
    # The blade, and what it pushes
    for y in range(36, 63):
        x = 9 + 4.5 * ((y - 49) / 13) ** 2
        d.fill(x, y, x + 2.6, y, lambda a, b, x=x: PAINT["blue"][0 if a < x + 1 else 1])
    d.line(13, 49, 18, 46, GRAY, 2)
    rnd = random.Random(21)
    for _ in range(90):
        x = rnd.uniform(0, 11)
        d.dot(x, 62 - rnd.uniform(0, 4 + x * 1.1), rnd.choice(FROST[:3]))
    for x, y in ((6, 40), (3, 45), (8, 34), (2, 37)):
        d.dot(x, y, WHITE)
    d.shade(17, 46)
    return d


def lighthouse():
    d = Drawing()
    for n in range(20):
        half = 0.4 + n * 0.32
        for side in (-1, 1):
            d.fill(24 + side * (5 + n), 12 - half, 24 + side * (5 + n), 12 + half, lambda x, y, n=n: (GOLD[0] if n < 6 else GOLD[1] if n < 12 else GOLD[2]) if (x + int(y)) % 2 == 0 else None)
    d.tube(16, 19, 32, 59, HULL, wide_top=9)
    for top in (22, 34, 46):
        for y in range(top, top + 6):
            for x in range(14, 35):
                old = d.image.getpixel((x, y))
                if old[3]:
                    d.dot(x, y, PAINT["red"][min(3, HULL.index(old[:3]))])
    d.fill(19, 9, 29, 16, lambda x, y: GOLD[0] if 21 < x < 27 else GOLD[1]), d.fill(22, 11, 26, 14, WHITE)
    d.fill(18, 17, 30, 18, lambda x, y: METAL[0 if y == 17 else 2]), d.dome(24, 8, 5.5, PAINT["blue"], 0.8), d.lamp(24, 1)
    d.window(23, 30, 2, 3), d.window(23, 42, 2, 3), d.fill(21, 53, 27, 59, SLATE), d.fill(22, 54, 26, 59, MIST)
    d.fill(10, 60, 38, 62, lambda x, y: METAL[0 if y == 60 else 2])
    d.shade(10, 38)
    return d


MACHINES = [
    (drill, smelter, workshop),
    (rovers, brickworks, lambda: garden(0)),
    (harpoon, crusher, foundry),
    (balloon, gasworks, scoop),
    (cutter, ringmill, laboratory),
    (pump, bottling, batteries),
    (kites, compressor, windfarm),
    (sled, kiln, coldstore),
    (museum, giftshop, lambda: dish(2)),
    (net, snowplow, lighthouse),
]


def deck(seed, clouds):
    """A platform of steel, with clouds below it, or only stars."""
    d = Drawing(WIDE, HIGH)
    rnd = random.Random(seed)
    wave = noise(seed + 20)
    for _ in range(80):
        d.dot(rnd.randrange(WIDE), rnd.randrange(70), rnd.choice((STONE, STONE, GRAY, SLATE, NAVY, WHITE)))
    if clouds:
        top = lambda x: 58 + 5 * wave(x / 9, 3, 5) + 2 * wave(x / 3, 9, 2)
        for x in range(WIDE):
            for y in range(math.floor(top(x)), HIGH):
                band = (y - top(x)) / 7 + 0.9 * wave(x / 11, y / 3, 3)
                d.dot(x, y, clouds[max(0, min(len(clouds) - 1, int(band)))])
    d.fill(0, 72, WIDE - 1, 74, lambda x, y: METAL[0 if y == 72 else 1 if y == 73 else 2])
    d.fill(0, 75, WIDE - 1, 77, lambda x, y: SLATE if x % 12 else STONE)
    for x in range(6, WIDE, 24):
        d.fill(x, 74, x + 5, 74, RED if x % 48 == 6 else BLUE)
    for x in range(0, WIDE, 18):
        d.line(x, 78, x + 9, 83, STONE), d.line(x + 9, 83, x + 18, 78, SLATE)
        d.dot(x, 78, PALE)
    d.fill(0, 83, WIDE - 1, 83, SLATE)
    return d


LANDS = [
    lambda: ground(0, [PALE, GRAY, STONE, SLATE, COAL]),
    lambda: ground(1, [(255, 150, 140), EMBER, RUST, (140, 14, 8), WINE]),
    lambda: ground(6, [GRAY, STONE, SLATE, (48, 48, 54), COAL]),
    lambda: deck(31, [(255, 214, 206), PALE, (236, 120, 108), EMBER, RUST]),
    lambda: ground(7, [WHITE, PALE, GRAY, STONE, SLATE]),
    lambda: deck(33, [WHITE, ICE, MIST, SKY, AZURE]),
    lambda: deck(35, [SKY, AZURE, BLUE, NAVY, DEEP]),
    lambda: ground(9, [WHITE, (255, 214, 206), PALE, GRAY, RUST]),
    lambda: deck(37, None),
    lambda: ground(12, [WHITE, ICE, SKY, NAVY, DEEP]),
]

if __name__ == "__main__":
    sheet = Image.new("RGBA", (W * 3, H * len(MACHINES)))
    for row, machines in enumerate(MACHINES):
        for i, machine in enumerate(machines):
            sheet.paste(machine().image, (i * W, row * H))
    sheet.save(HERE / "works.png", optimize=True)
    lands = Image.new("RGBA", (WIDE * 2, HIGH * len(LANDS)))
    for row, land in enumerate(LANDS):
        image = land().image
        lands.paste(image, (0, row * HIGH))
        lands.paste(image.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (WIDE, row * HIGH))
    lands.save(HERE / "worklands.png", optimize=True)
