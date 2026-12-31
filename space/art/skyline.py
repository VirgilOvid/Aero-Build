"""Draws the town that grows behind the buildings of a colony into skyline.png.

    python space/art/skyline.py        (needs Pillow)

There is a layer for each size after the first one (SIZES in ../outposts.mjs), below each
other, 360 by 104 pixels each. A colony shows all layers up to its own size. The smallest
screen shows only the middle 190 pixels. Helpers come from outposts.py.
"""
import math
import random
from pathlib import Path

from PIL import Image

from draw import BLUE, DEEP, ICE, MIST, NAVY, RED, SKY, WHITE
from outposts import GOLD, WIDE, Drawing

HIGH = 104
FLOOR = 93  # Behind the front edge of the ground.
SIZES = 8
# Edge in the light, wall, wall in the shade. The ones in the back are darker.
FAR = [(52, 60, 86), (30, 35, 53), (20, 24, 38)]
MID = [(74, 84, 116), (42, 49, 72), (27, 32, 49)]
NEAR = [(104, 116, 150), (60, 69, 97), (38, 45, 66)]


def tower(d, x, wide, high, tones, seed, top="flat", lit=0.42):
    """A house or a tower with windows, some of them lit."""
    rnd = random.Random(seed)
    up = FLOOR - high
    d.fill(x, up, x + wide - 1, FLOOR, lambda a, b: tones[0 if a == x or b == up else 2 if a >= x + wide * 0.68 else 1])
    if top == "dome":
        d.dome(x + (wide - 1) / 2, up - 1, wide / 2, [tones[0], tones[0], tones[1], tones[2]])
    if top == "steps":
        d.fill(x + 2, up - 4, x + wide - 3, up - 1, lambda a, b: tones[0 if a == x + 2 or b == up - 4 else 2 if a >= x + wide * 0.68 else 1])
        d.fill(x + 4, up - 7, x + wide - 5, up - 5, lambda a, b: tones[0 if a == x + 4 or b == up - 7 else 2 if a >= x + wide * 0.68 else 1])
    if top in ("mast", "steps"):
        above = up - (8 if top == "steps" else 1)
        d.line(x + wide // 2, above - 7, x + wide // 2, above, tones[0]), d.dot(x + wide // 2, above - 8, RED)
    if top == "slope":
        for n in range(wide // 2):
            d.fill(x, up - n - 1, x + wide - 1 - n * 2, up - n - 1, lambda a, b: tones[0 if a == x else 1])
    for y in range(up + 3, FLOOR - 1, 4):
        for a in range(x + 2, x + wide - 2, 3):
            if rnd.random() < lit:
                color = rnd.choices((GOLD[0], GOLD[1], MIST, SKY), (3, 4, 2, 1))[0]
                d.dot(a, y, color), d.dot(a, y + 1, color)


def hut(d, x, r, tones, seed):
    d.dome(x, FLOOR, r, [tones[0], tones[0], tones[1], tones[2]], 0.9)
    rnd = random.Random(seed)
    for a in range(-r + 3, r - 2, 3):
        d.dot(x + a, FLOOR - 2, GOLD[1] if rnd.random() < 0.7 else MIST), d.dot(x + a, FLOOR - 1, GOLD[2])


def village():
    d = Drawing(WIDE, HIGH)
    for i, (x, r) in enumerate(((40, 6), (58, 9), (74, 6), (286, 8), (303, 5), (318, 7))):
        hut(d, x, r, NEAR, i)
    for i, (x, wide, high, top) in enumerate(((88, 9, 27, "flat"), (131, 10, 36, "mast"), (222, 10, 30, "slope"), (268, 9, 24, "flat"), (26, 8, 14, "flat"), (330, 9, 16, "slope"))):
        tower(d, x, wide, high, NEAR, 10 + i, top)
    return d


def town():
    d = Drawing(WIDE, HIGH)
    for i, (x, wide, high, top) in enumerate(((78, 11, 34, "dome"), (112, 10, 41, "flat"), (156, 11, 45, "slope"), (240, 11, 39, "dome"), (280, 10, 33, "mast"), (10, 11, 22, "dome"), (46, 9, 26, "mast"), (308, 11, 28, "flat"), (342, 10, 20, "dome"))):
        tower(d, x, wide, high, NEAR if i % 2 else MID, 30 + i, top)
    return d


def city():
    d = Drawing(WIDE, HIGH)
    for i, (x, wide, high, top) in enumerate(((99, 13, 52, "steps"), (143, 12, 56, "mast"), (190, 13, 61, "flat"), (226, 13, 53, "steps"), (256, 12, 48, "slope"), (30, 13, 38, "steps"), (64, 12, 44, "flat"), (292, 13, 45, "steps"), (322, 12, 36, "mast"), (0, 9, 30, "flat"))):
        tower(d, x, wide, high, MID, 60 + i, top)
    return d


def metropolis():
    d = Drawing(WIDE, HIGH)
    for i, (x, wide, high, top) in enumerate(((86, 14, 62, "slope"), (120, 15, 70, "steps"), (168, 16, 74, "dome"), (207, 14, 68, "mast"), (247, 15, 63, "steps"), (276, 13, 57, "dome"), (18, 14, 50, "mast"), (50, 14, 57, "dome"), (304, 14, 55, "slope"), (336, 15, 47, "steps"))):
        tower(d, x, wide, high, FAR if i % 2 else MID, 90 + i, top, 0.36)
    # Bridges between them
    for x, y, wide in ((101, 47, 19), (184, 40, 23), (222, 52, 25)):
        d.fill(x, y, x + wide, y + 1, lambda a, b, y=y: MID[0 if b == y else 2])
    return d


def capital():
    d = Drawing(WIDE, HIGH)
    for i, (x, wide, high, top) in enumerate(((103, 16, 78, "dome"), (151, 17, 85, "steps"), (194, 15, 80, "mast"), (234, 17, 82, "dome"), (72, 14, 66, "steps"), (264, 14, 70, "mast"), (4, 14, 58, "dome"), (36, 13, 63, "slope"), (290, 14, 64, "dome"), (318, 15, 60, "steps"))):
        tower(d, x, wide, high, FAR, 120 + i, top, 0.33)
    # Lights that go up into the sky
    for x in (111, 242):
        for y in range(2, 8):
            d.dot(x, y, SKY if y % 2 else BLUE)
    return d


def hub():
    d = Drawing(WIDE, HIGH)
    # An elevator to a station in orbit, and ships that come and go
    for y in range(9, FLOOR):
        d.dot(180, y, MIST if y % 6 < 4 else SKY), d.dot(181, y, NAVY)
    for y in (24, 47):
        d.box(178, y, 183, y + 5, [WHITE, MIST, SKY, BLUE]), d.fill(179, y + 2, 182, y + 2, GOLD[1])
    d.fill(160, 6, 201, 9, lambda a, b: [ICE, MIST, SKY, NAVY][b - 6])
    d.box(172, 2, 189, 11, [WHITE, ICE, MIST, SKY])
    for a in range(163, 200, 4):
        d.dot(a, 7, GOLD[1])
    for a in (175, 179, 183, 187):
        d.dot(a, 6, NAVY), d.dot(a, 7, NAVY)
    d.dot(160, 5, RED), d.dot(201, 5, RED)
    for x, y, side in ((106, 14, 1), (258, 20, -1), (44, 24, 1), (320, 12, -1)):
        d.fill(x - 3, y, x + 3, y + 1, lambda a, b, y=y: WHITE if b == y else MIST), d.dot(x + 4 * side, y + 1, ICE)
        for n in range(1, 8):
            d.dot(x - (3 + n) * side, y + 1, GOLD[min(3, n // 2)] if n < 6 else DEEP)
    return d


def starport():
    """A ring around the whole world, through the station."""
    d = Drawing(WIDE, HIGH)
    for x in range(WIDE):
        y = 8 + ((x - 180) / 180) ** 2 * 26
        d.fill(x, y, x, y + 2, lambda a, b, y=y: [ICE, MIST, SKY][min(2, b - math.floor(y))])
        if x % 24 < 2:
            d.fill(x, y - 1, x, y + 3, WHITE if x % 24 == 0 else SKY)
        elif x % 6 == 0:
            d.dot(x, y + 1, GOLD[1])
        if x % 48 == 24:
            d.line(x, y + 4, x, y + 8, NAVY), d.fill(x - 1, y + 9, x + 1, y + 11, MIST), d.dot(x, y + 10, RED)
    return d


def wonder():
    """Two golden towers with a light on top."""
    d = Drawing(WIDE, HIGH)
    for x, top in ((99, 20), (263, 26)):
        for y in range(top, FLOOR + 1):
            half = 3 + 8 * ((y - top) / (FLOOR - top)) ** 1.7
            d.fill(x - half, y, x + half, y, lambda a, b, half=half: GOLD[0] if a < x - half + 1.5 else GOLD[1] if a < x + half * 0.1 else GOLD[2] if a < x + half * 0.7 else GOLD[3])
            if (y - top) % 9 == 4:
                d.fill(x - half, y, x + half, y, GOLD[3])
            elif (y - top) % 9 in (7, 8):
                for a in range(math.ceil(x - half) + 2, math.floor(x + half) - 1, 3):
                    d.dot(a, y, WHITE)
        d.line(x, top - 7, x, top - 1, GOLD[0])
        for a, b in ((0, -9), (-1, -9), (1, -9), (0, -10), (0, -8)):
            d.dot(x + a, top + b, WHITE)
        for n in range(3, 8, 2):
            for a, b in ((n, 0), (-n, 0), (0, -n), (n - 1, n - 1), (1 - n, 1 - n), (n - 1, 1 - n), (1 - n, n - 1)):
                d.dot(x + a, top - 9 + b, GOLD[1] if n < 5 else GOLD[2])
    return d


if __name__ == "__main__":
    layers = [village, town, city, metropolis, capital, hub, starport, wonder]
    assert len(layers) == SIZES
    sheet = Image.new("RGBA", (WIDE, HIGH * SIZES))
    for i, draw in enumerate(layers):
        sheet.paste(draw().image, (0, i * HIGH))
    colors = sheet.getcolors(4096)
    assert len(colors) <= 256, len(colors)
    sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(Path(__file__).with_name("skyline.png"), optimize=True)
    print("skyline", sheet.size, len(colors), "colors")
