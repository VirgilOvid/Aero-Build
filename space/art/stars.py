"""Draws the stars of the voyages (../stars.mjs), 96 by 96 pixels each, into stars.png.

    python space/art/stars.py        (needs Pillow)

They use the helpers and the colors of draw.py. stars.json says where each one is.
"""
import json
import math
import random
from pathlib import Path

from PIL import Image

from draw import (
    AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE, ball, noise, ring,
)

N = 96
MID = (N - 1) / 2
BLUSH, ROSE, CLAY = (253, 213, 211), (250, 140, 135), (135, 7, 0)
# From the middle to the edge, and then the glow.
DWARF = [BLUSH, ROSE, RED, EMBER, RUST, RUST]
DEEP_RED = [ROSE, RED, EMBER, RUST, CLAY, WINE]
ORANGE = [WHITE, BLUSH, ROSE, ROSE, RED, EMBER]
SUNNY = [WHITE, WHITE, BLUSH, BLUSH, ROSE, RED]
WHITISH = [WHITE, WHITE, WHITE, ICE, MIST, SKY]
HOT = [WHITE, WHITE, ICE, MIST, SKY, AZURE]


def new():
    return Image.new("RGBA", (N, N))


def dot(image, x, y, color, size=1):
    for a in range(size):
        for b in range(size):
            if 0 <= x + a < N and 0 <= y + b < N:
                image.putpixel((int(x + a), int(y + b)), (*color, 255))


def star(image, seed, tones, r, at=(MID, MID), glow=None, flat=1.0, spots=0, rays=0, poles=False):
    """A star shines by itself: bright in the middle, with grains, darker at the edge."""
    cx, cy = at
    glow = glow or r * 1.42
    wave = noise(seed)
    rnd = random.Random(seed)
    dark = []
    for _ in range(spots):
        turn, far = rnd.uniform(0, math.tau), rnd.uniform(0.15, 0.7) * r
        dark.append((cx + far * math.cos(turn), cy + 0.7 * far * math.sin(turn), rnd.uniform(0.07, 0.15) * r))
    for n in range(rays):
        turn = math.tau * n / rays
        for step in range(int(r), int(glow * 1.25)):
            x, y = cx + step * math.cos(turn), cy + step * math.sin(turn)
            if step < (r + glow) / 2 or step % 3:
                dot(image, round(x), round(y), tones[2] if step < glow else tones[4])
    for y in range(N):
        for x in range(N):
            dx, dy = x - cx, (y - cy) / flat
            d = math.hypot(dx, dy)
            if d <= r:
                height = math.sqrt(1 - (d / r) ** 2)
                value = (1 - height) * 0.85 + 0.16 * wave(x - cx, y - cy, 7) + 0.1 * wave(x - cx + 60, y - cy, 3) + 0.05
                if poles:
                    value += 0.55 * (1 - abs(dy) / r) - 0.3
                for sx, sy, size in dark:
                    near = math.hypot(x - sx, (y - sy) * 1.3)
                    value += 0.5 if near < size else 0.2 if near < size * 1.8 else 0
                color = tones[min(4, max(0, int(value * 5)))]
                image.putpixel((x, y), (*color, 255))
            elif d < glow and image.getpixel((x, y))[3] == 0:
                fade = (d - r) / (glow - r) + 0.22 * wave(x - cx, y - cy, 6)
                if fade < 0.22 or fade < 0.5 and (x + y) % 2 == 0 or fade < 0.78 and x % 2 == 0 and y % 2 == 0 or fade < 1 and x % 4 == 0 and y % 4 == 0:
                    dot(image, x, y, tones[4 if fade < 0.3 else 5])


def flare(image, cx, cy, r, turn, size, colors=(BLUSH, ROSE, RED)):
    """An arch of hot gas at the edge."""
    mx, my = cx + r * math.cos(turn), cy + r * math.sin(turn)
    for i, color in enumerate(colors):
        wide = size - i * 1.6
        for step in range(200):
            a = turn - math.pi / 2 + math.pi * step / 199
            x, y = mx + wide * math.cos(a) * 1.0, my + wide * math.sin(a) * 1.0
            if math.hypot(x - cx, y - cy) > r - 1:
                dot(image, round(x), round(y), color)


def orbit(image, wide, high, turn, color, front, at=(MID, MID), dash=0):
    layer = new()
    ring(layer, *at, wide, high, turn, color, front, 1.2)
    for y in range(N):
        for x in range(N):
            if layer.getpixel((x, y))[3] and (not dash or (x + y) % dash):
                image.putpixel((x, y), layer.getpixel((x, y)))


def dust(image, seed, wide, high, turn, count, colors, front, at=(MID, MID), spread=0.09):
    rnd = random.Random(seed)
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    for _ in range(count):
        a, far = rnd.uniform(0, math.tau), rnd.gauss(1, spread)
        u, v = wide * far * math.cos(a), high * far * math.sin(a)
        if (v > 0) == front:
            dot(image, round(at[0] + u * c - v * s), round(at[1] + u * s + v * c), rnd.choice(colors), rnd.choice((1, 1, 1, 2)))


def planet(image, x, y, r, tones, seed=1):
    ball(image, x, y, r, tones, tones[0], seed, rough=0.1, size=5)


ROCKY = [PALE, GRAY, GRAY, STONE, SLATE, COAL]
WATER = [ICE, MIST, SKY, BLUE, NAVY, DEEP]
RUSTY = [BLUSH, ROSE, RED, RUST, WINE, CLAY]


def barnard():
    image = new()
    # It moves faster across our sky than any other star.
    rnd = random.Random(4)
    for n in range(11):
        y, long = 30 + 4 * n, rnd.randint(10, 26)
        for x in range(long):
            if x % 5 != 3:
                dot(image, 2 + rnd.randint(0, 1) + x + n % 3 * 4, y, RUST if x < long / 2 else EMBER)
    star(image, 1, DWARF, 24, (56, MID), spots=3)
    return image


def wolf359():
    image = new()
    star(image, 2, DEEP_RED, 20, (MID, 52), spots=2)
    flare(image, MID, 52, 20, -1.1, 12)
    flare(image, MID, 52, 20, -2.5, 6)
    return image


def lalande():
    image = new()
    star(image, 3, DWARF, 30, spots=1)
    return image


def luyten726():
    image = new()
    star(image, 4, DEEP_RED, 17, (28, 60), 25)
    star(image, 5, DWARF, 17, (67, 34), 26, rays=0)
    flare(image, 67, 34, 17, -0.4, 13, (WHITE, BLUSH, ROSE))
    flare(image, 67, 34, 17, -1.7, 9, (WHITE, BLUSH, ROSE))
    return image


def ross154():
    image = new()
    star(image, 16, DEEP_RED, 26, spots=8)
    return image


def ross248():
    image = new()
    star(image, 7, DEEP_RED, 23, (MID, MID), spots=4)
    # Voyager 2 on its way past, as a speck with its dish.
    for x, y, color in ((12, 78, WHITE), (13, 77, WHITE), (14, 78, PALE), (13, 79, GRAY), (15, 80, GRAY), (17, 82, STONE), (11, 80, STONE), (9, 82, SLATE)):
        dot(image, x, y, color, 1)
    return image


def lacaille():
    image = new()
    star(image, 8, [WHITE, BLUSH, ROSE, RED, EMBER, RUST], 29, spots=2)
    # How wide it is.
    for x in range(int(MID) - 29, int(MID) + 31):
        if x % 4:
            dot(image, x, 90, PALE)
    for y in range(86, 95):
        dot(image, int(MID) - 29, y, PALE)
        dot(image, int(MID) + 30, y, PALE)
    return image


def ross128():
    image = new()
    orbit(image, 42, 12, -16, SLATE, False)
    star(image, 9, DWARF, 22, glow=30)
    orbit(image, 42, 12, -16, STONE, True)
    planet(image, 74, 52, 7, WATER, 5)
    return image


def sirius():
    image = new()
    star(image, 10, HOT, 27, (45, 50), 40, rays=8)
    star(image, 11, HOT, 3, (86, 16), 7)
    return image


def epseridani():
    image = new()
    dust(image, 1, 43, 13, -20, 260, (GRAY, STONE, SLATE, ROSE), False)
    star(image, 12, ORANGE, 21, glow=29, spots=3)
    dust(image, 2, 43, 13, -20, 260, (PALE, GRAY, STONE, ROSE), True)
    dust(image, 3, 31, 9, -20, 110, (GRAY, STONE), True, spread=0.04)
    return image


def cygni61():
    image = new()
    orbit(image, 40, 20, -30, SLATE, False, dash=3)
    orbit(image, 40, 20, -30, SLATE, True, dash=3)
    star(image, 13, ORANGE, 19, (28, 60), 27, spots=2)
    star(image, 14, [BLUSH, ROSE, RED, RED, EMBER, RUST], 16, (69, 33), 23, spots=2)
    return image


def procyon():
    image = new()
    star(image, 15, [WHITE, WHITE, WHITE, ICE, BLUSH, ROSE], 29, (43, 51), 40, rays=4)
    star(image, 16, HOT, 2.4, (85, 20), 5)
    return image


def epsindi():
    image = new()
    star(image, 17, ORANGE, 23, (39, 43), 32, spots=2)
    planet(image, 76, 72, 7, [RED, RUST, CLAY, WINE, WINE, COAL], 6)
    planet(image, 87, 62, 5, [ROSE, RUST, CLAY, WINE, WINE, COAL], 7)
    return image


def tauceti():
    image = new()
    dust(image, 5, 46, 17, 28, 200, (SLATE, STONE, GRAY), False, spread=0.12)
    star(image, 18, SUNNY, 24, glow=33, spots=4)
    dust(image, 6, 46, 17, 28, 200, (GRAY, STONE, PALE), True, spread=0.12)
    return image


def kapteyn():
    image = new()
    # Old, and it runs against the traffic: two streams of stars that pass it.
    rnd = random.Random(9)
    for _ in range(70):
        x, y = rnd.uniform(0, N), rnd.gauss(MID, 30)
        for step in range(rnd.randint(1, 4)):
            dot(image, x + step, y, rnd.choice((SLATE, STONE, GRAY)))
    star(image, 19, [ROSE, RED, RUST, CLAY, WINE, CLAY], 25, spots=2)
    return image


def gliese581():
    image = new()
    for wide in (30, 38, 46):
        orbit(image, wide, wide * 0.3, 0, SLATE, False)
    star(image, 20, DWARF, 18, glow=25, spots=2)
    for wide in (30, 38, 46):
        orbit(image, wide, wide * 0.3, 0, STONE, True)
    planet(image, 27, 54, 3.4, ROCKY)
    planet(image, 63, 58, 5.6, WATER, 3)
    planet(image, 35, 61, 4.4, RUSTY, 4)
    return image


def altair():
    image = new()
    star(image, 21, WHITISH, 36, glow=46, flat=0.78, poles=True)
    return image


def vega():
    image = new()
    dust(image, 7, 45, 40, 0, 90, (NAVY, BLUE, SLATE), False, spread=0.05)
    dust(image, 8, 45, 40, 0, 90, (NAVY, BLUE, SLATE), True, spread=0.05)
    star(image, 22, HOT, 26, glow=37, rays=8)
    return image


def fomalhaut():
    image = new()
    dust(image, 9, 45, 19, -24, 420, (SLATE, STONE, RUST), False, (MID + 2, MID), 0.045)
    star(image, 23, WHITISH, 17, (MID - 3, MID), 27, rays=4)
    dust(image, 10, 45, 19, -24, 460, (GRAY, ROSE, PALE, STONE), True, (MID + 2, MID), 0.045)
    return image


def pollux():
    image = new()
    star(image, 24, ORANGE, 35, (44, 51), 44, spots=1)
    planet(image, 86, 15, 6, RUSTY, 8)
    return image


def arcturus():
    image = new()
    star(image, 25, [BLUSH, BLUSH, ROSE, RED, EMBER, RUST], 41, glow=48, spots=2)
    return image


def trappist():
    image = new()
    star(image, 26, DEEP_RED, 16, (MID, 40), 24, spots=2)
    sizes = (3, 3.2, 2.4, 2.8, 3.2, 3.4, 2.2)
    for i, r in enumerate(sizes):
        tones = (RUSTY, ROCKY, ROCKY, WATER, WATER, WATER, ROCKY)[i]
        planet(image, 9 + i * 13, 70 + round(5 * math.sin(math.pi * i / 6)), r * 1.45, tones, 20 + i)
    return image


def capella():
    image = new()
    star(image, 27, SUNNY, 24, (31, 36), 32, spots=1)
    star(image, 28, [WHITE, BLUSH, BLUSH, ROSE, RED, EMBER], 19, (66, 59), 27)
    star(image, 29, DEEP_RED, 3, (17, 86), 6)
    star(image, 30, DEEP_RED, 2.4, (27, 90), 5)
    return image


def pegasi51():
    image = new()
    star(image, 31, SUNNY, 34, spots=1)
    planet(image, 61, 56, 6, [RUST, CLAY, WINE, WINE, COAL, COAL], 9)
    return image


def teegarden():
    image = new()
    star(image, 33, DEEP_RED, 15, (40, 54), 23, spots=2)
    planet(image, 74, 30, 8, WATER, 31)
    planet(image, 85, 58, 5, ROCKY, 32)
    return image


def gliese876():
    image = new()
    # Three of its planets keep time with each other.
    for wide in (28, 37, 46):
        orbit(image, wide, wide * 0.42, 14, SLATE, False, dash=4)
    star(image, 34, DWARF, 17, glow=24, spots=3)
    for wide in (28, 37, 46):
        orbit(image, wide, wide * 0.42, 14, STONE, True, dash=4)
    planet(image, 26, 47, 5, RUSTY, 33)
    planet(image, 60, 66, 7.5, [WHITE, BLUSH, ROSE, RUST, WINE, CLAY], 34)
    planet(image, 86, 64, 4.6, WATER, 35)
    return image


def oph70():
    image = new()
    orbit(image, 41, 25, 35, SLATE, False, dash=3)
    orbit(image, 41, 25, 35, SLATE, True, dash=3)
    star(image, 35, [WHITE, BLUSH, BLUSH, ROSE, RED, EMBER], 21, (33, 38), 29, spots=5)
    star(image, 36, [BLUSH, ROSE, RED, RED, EMBER, RUST], 14, (71, 68), 21, spots=2)
    return image


def etacas():
    image = new()
    star(image, 37, SUNNY, 27, (53, 42), 37, spots=1)
    star(image, 38, DWARF, 10, (17, 80), 15)
    return image


def betapic():
    image = new()
    # We see its wide disk of dust from the side.
    dust(image, 11, 46, 4, -32, 520, (SLATE, STONE, RUST), False, spread=0.3)
    star(image, 39, WHITISH, 17, glow=27, rays=4)
    dust(image, 12, 46, 4, -32, 560, (GRAY, PALE, ROSE, STONE), True, spread=0.3)
    planet(image, 74, 29, 4.4, RUSTY, 36)
    return image


def aldebaran():
    image = new()
    star(image, 40, [ROSE, ROSE, RED, EMBER, RUST, RUST], 38, (42, 53), 46, spots=4)
    # Pioneer 10, still far away: its dish, and the arm with the power.
    for x, y, color in ((86, 10, WHITE), (87, 9, WHITE), (85, 11, WHITE), (88, 11, PALE), (87, 12, PALE), (89, 13, GRAY), (91, 14, STONE), (85, 14, GRAY), (84, 16, STONE)):
        dot(image, x, y, color)
    return image


DRAW = (
    barnard, wolf359, lalande, luyten726, ross154, ross248, lacaille, ross128,
    sirius, epseridani, cygni61, procyon, epsindi, tauceti, kapteyn, gliese581,
    altair, vega, fomalhaut, pollux, arcturus, trappist, capella, pegasi51,
    teegarden, gliese876, oph70, etacas, betapic, aldebaran,
)

if __name__ == "__main__":
    ACROSS = 8
    sheet = Image.new("RGBA", (ACROSS * N, math.ceil(len(DRAW) / ACROSS) * N))
    for i, draw in enumerate(DRAW):
        sheet.paste(draw(), (i % ACROSS * N, i // ACROSS * N))
    pixels = list(zip(*[iter(sheet.tobytes())] * 4))
    colors = sorted(set(pixels), key=lambda c: (c[3], c))
    small_sheet = Image.new("P", sheet.size)
    small_sheet.putpalette([v for c in colors for v in c[:3]])
    small_sheet.putdata(list(map({c: i for i, c in enumerate(colors)}.get, pixels)))
    here = Path(__file__)
    small_sheet.save(here.with_name("stars.png"), optimize=True, transparency=bytes(c[3] for c in colors))
    here.with_name("stars.json").write_text(json.dumps([draw.__name__ for draw in DRAW]) + "\n")
    print("stars", len(DRAW), sheet.size, len(colors), "colors")
