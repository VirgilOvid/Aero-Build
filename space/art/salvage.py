"""Draws what the crew brings back (../salvage.mjs) into salvage.png.

    python space/art/salvage.py        (needs Pillow)

All of them are beside each other, 64 by 64 pixels each, in the order of SALVAGE. The
helpers come from outposts.py and works.py. The light comes from the top left, as
everywhere, and a thin blue rim shines at the bottom right.
"""
import math
import random
from pathlib import Path

from PIL import Image

from draw import AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE, noise
from outposts import BLACK, DARK, GOLD, HULL, LEAF, METAL, PAINT, Drawing
from works import FROST, WOOD, ring, wheel

N = 64
CELL = [SKY, BLUE, NAVY, DEEP]


def turned(d, cx, cy, wide, high, turn, paint):
    """A rectangle at an angle. `paint(u, v)` has its color, from 0 to 1 along both sides."""
    c, s = math.cos(turn), math.sin(turn)
    reach = math.ceil(math.hypot(wide, high) / 2) + 1
    for y in range(cy - reach, cy + reach + 1):
        for x in range(cx - reach, cx + reach + 1):
            u, v = (x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c
            if abs(u) <= wide / 2 and abs(v) <= high / 2:
                d.dot(x, y, paint(u / wide + 0.5, v / high + 0.5))


def cells(across, down, wide, high, tones=CELL):
    """Solar cells with thin lines between them."""
    def paint(u, v):
        x, y = u * wide, v * high
        if x < 1 or y < 1 or x > wide - 1 or y > high - 1:
            return PALE if x < 1 or y < 1 else STONE
        if x % (wide / across) < 1 or y % (high / down) < 1:
            return tones[3]
        return tones[0 if u + v < 0.5 else 1 if u + v < 1.3 else 2]
    return paint


def plain(tones, edge=0.12):
    def paint(u, v):
        return tones[0 if v < edge else 3 if v > 1 - edge else 2 if u > 1 - edge else 1]
    return paint


def rock(d, cx, cy, r, tones, seed, flat=0.85, rough=0.3, skin=None):
    wave = noise(seed)
    for y in range(N):
        for x in range(N):
            dx, dy = (x - cx) / r, (y - cy) / (r * flat)
            far = math.hypot(dx, dy)
            edge = 1 + rough * wave(math.cos(math.atan2(dy, dx)) * 9, math.sin(math.atan2(dy, dx)) * 9, 6)
            if far > edge:
                continue
            light = -0.6 * dx - 0.55 * dy + 0.55 * math.sqrt(max(0, 1 - (far / edge) ** 2)) + 0.35 * wave(x, y, 7)
            tone = 0 if light > 0.72 else 1 if light > 0.25 else 2 if light > -0.2 else 3
            d.dot(x, y, skin(x, y, tone) if skin else tones[tone])


def spark(d, x, y, long=3, color=WHITE):
    for n in range(-long, long + 1):
        d.dot(x + n, y, color if abs(n) < long else MIST), d.dot(x, y + n, color if abs(n) < long else MIST)


def satellite():
    d = Drawing(N, N)
    for side in (-1, 1):
        turned(d, 32 + side * 19, 31 - side * 10, 20, 14, -0.5, cells(4, 2, 20, 14))
        d.line(32, 31, 32 + side * 10, 31 - side * 5, STONE, 2)
    # One of the panels is broken.
    for x, y in ((6, 43), (7, 44), (8, 45), (9, 47), (10, 46), (5, 44), (6, 45), (7, 46), (8, 47), (4, 45), (5, 46), (6, 47), (7, 48), (4, 46), (5, 47), (11, 47)):
        d.image.putpixel((x, y), (0, 0, 0, 0))
    turned(d, 32, 31, 15, 18, -0.5, plain([GOLD[0], GOLD[1], GOLD[2], GOLD[3]]))
    turned(d, 32, 31, 15, 3, -0.5, plain([PALE, GRAY, STONE, SLATE]))
    ring(d, 41, 48, 8, 3, HULL, 0.8), d.fill(38, 46, 44, 50, GRAY), d.line(41, 48, 47, 55, PALE), d.dot(47, 55, RED), d.dot(48, 55, RED)
    d.line(26, 22, 21, 11, GRAY), d.fill(20, 9, 21, 10, RED)
    return d


def crate():
    d = Drawing(N, N)
    d.fill(8, 22, 55, 54, lambda x, y: DARK[0 if y == 22 else 3 if y > 52 or x > 53 else 1 if x < 34 else 2])
    d.fill(8, 14, 55, 23, lambda x, y: METAL[0 if y < 16 else 3 if y > 21 else 1 if x < 36 else 2])
    for left in (13, 46):
        d.fill(left, 14, left + 4, 54, lambda x, y: PAINT["red"][0 if x == left else 1 if x < left + 3 else 2])
    d.box(24, 24, 39, 41, GOLD)
    d.fill(27, 27, 36, 33, BLACK)
    for n, x in enumerate((28, 31, 34)):
        d.fill(x, 29, x + 1, 31, RED if n < 2 else SKY)
    for y in (35, 38):
        for x in (27, 31, 35):
            d.fill(x, y, x + 1, y + 1, WOOD[2])
    for x in (20, 43):
        d.dot(x, 26, PALE), d.dot(x, 50, PALE)
    d.fill(6, 55, 57, 56, BLACK)
    return d


def ice():
    d = Drawing(N, N)
    # A core in layers, as it comes out of the drill
    def paint(u, v):
        x = u * 52
        light = 0 if v < 0.25 else 1 if v < 0.6 else 2 if v < 0.85 else 3
        if 14 < x < 16 or 30 < x < 33 or 40 < x < 41:
            return (STONE, STONE, SLATE, COAL)[light]
        if 22 < x < 26:
            return (MIST, SKY, BLUE, NAVY)[light]
        return FROST[light]
    turned(d, 32, 31, 52, 15, -0.55, paint)
    # The cut
    for y in range(8, 30):
        for x in range(42, 63):
            u, v = (x - 54) * math.cos(-0.55) + (y - 17) * math.sin(-0.55), -(x - 54) * math.sin(-0.55) + (y - 17) * math.cos(-0.55)
            far = math.hypot(u / 3.4, v / 7.4)
            if far <= 1:
                d.dot(x, y, WHITE if far < 0.45 else ICE if far < 0.8 else MIST)
    spark(d, 20, 33, 3), spark(d, 37, 20, 2)
    for x, y in ((16, 52), (24, 50), (11, 56), (30, 47)):
        d.dot(x, y, MIST), d.dot(x, y + 1, SKY)
    return d


def rover():
    d = Drawing(N, N)
    d.box(12, 30, 50, 40, HULL), d.fill(12, 35, 50, 36, RED)
    turned(d, 27, 27, 32, 5, 0, cells(6, 1, 32, 5))
    d.line(45, 30, 45, 15, GRAY, 2), d.box(40, 9, 53, 16, HULL), d.fill(49, 11, 52, 14, BLACK), d.dot(50, 12, SKY), d.fill(42, 11, 45, 14, BLACK), d.dot(43, 12, SKY)
    d.line(15, 30, 15, 16, STONE), d.lamp(15, 14)
    d.line(17, 41, 30, 46, STONE, 2), d.line(30, 46, 45, 41, STONE, 2)
    for x in (13, 31, 49):
        wheel(d, x, 49, 6.5)
        for n in range(8):
            a = n * math.pi / 4
            d.dot(x + 6.6 * math.cos(a), 49 + 6.6 * math.sin(a), GRAY)
    # Dust, because it stood there for years
    rnd = random.Random(3)
    for _ in range(40):
        x = rnd.randrange(12, 50)
        d.dot(x, rnd.choice((30, 31, 24)), (196, 120, 92))
    d.fill(3, 56, 60, 57, lambda x, y: (150, 74, 52) if (x * 7 + y) % 5 else (196, 120, 92))
    return d


def seeds():
    d = Drawing(N, N)
    # A pod that is open, with three seeds that glow
    for y in range(12, 58):
        for x in range(4, 60):
            dx, dy = (x - 32) / 27, (y - 40) / 17
            far = dx * dx + dy * dy
            if far > 1 or y < 34 + 4 * math.sin(x / 5):
                continue
            light = -0.5 * dx - 0.5 * dy + 0.6 * math.sqrt(1 - far)
            d.dot(x, y, (WOOD[0] if light > 0.7 else WOOD[1] if light > 0.35 else WOOD[2] if light > 0 else WOOD[3]))
    for x, y, r in ((18, 33, 7), (33, 29, 9), (47, 34, 6)):
        d.ball(x, y, r, LEAF), d.dot(x - r // 3, y - r // 3, WHITE), d.dot(x - r // 3 + 1, y - r // 3, WHITE)
    d.line(33, 20, 33, 11, LEAF[1])
    for side in (-1, 1):
        for n in range(5):
            d.line(33 + side, 13 - n // 2, 33 + side * (2 + n), 11 - n, LEAF[0 if side < 0 else 1])
    for y in (43, 49):
        for x in range(10, 55):
            if abs((x - 32) / 25) < math.sqrt(max(0, 1 - ((y - 40) / 17) ** 2)) and x % 3:
                d.dot(x, y + round(3 * (1 - ((x - 32) / 24) ** 2)), WOOD[3])
    return d


def sail():
    d = Drawing(N, N)
    # Four sheets around a small ship
    for y in range(4, 60):
        for x in range(4, 60):
            dx, dy = x - 32, y - 32
            far = abs(dx) + abs(dy)
            if far > 27 or abs(abs(dx) - abs(dy)) < 0 or min(abs(dx), abs(dy)) < 1:
                continue
            fold = (far // 3) % 2
            if dx < 0 and dy < 0:
                tones = (WHITE, ICE)
            elif dy < 0:
                tones = (ICE, MIST)
            elif dx < 0:
                tones = (MIST, SKY)
            else:
                tones = (SKY, BLUE)
            d.dot(x, y, tones[fold])
    for n in range(-28, 29):
        d.dot(32 + n, 32, STONE if n > 0 else PALE), d.dot(32, 32 + n, STONE if n > 0 else PALE)
    # A torn corner
    for y in range(40, 60):
        for x in range(40, 60):
            if x + y > 82 + (x * 5) % 4 and x > 41:
                d.image.putpixel((x, y), (0, 0, 0, 0))
    d.box(28, 28, 36, 36, GOLD), d.window(31, 31, 3, 3)
    for x, y in ((32, 3), (3, 32), (60, 32), (32, 60)):
        d.fill(x - 1, y - 1, x, y, RED)
    return d


def meteorite():
    d = Drawing(N, N)
    tones = [(190, 170, 160), (130, 112, 106), (84, 70, 68), (44, 36, 38)]
    rock(d, 31, 34, 23, tones, 5, 0.82, 0.32)
    rnd = random.Random(12)
    for _ in range(9):
        x, y, r = rnd.randrange(16, 46), rnd.randrange(22, 46), rnd.choice((2, 3, 3, 4))
        for v in range(-r, r + 1):
            for u in range(-r, r + 1):
                if u * u + v * v <= r * r and d.image.getpixel((x + u, y + v))[3]:
                    d.dot(x + u, y + v, tones[3] if u + v < 1 else tones[0])
    # Red crystals inside
    for x, y, high in ((37, 38, 12), (43, 40, 9), (31, 42, 9)):
        for n in range(high):
            half = min(3, n // 2, (high - n) // 1)
            d.fill(x - half, y - high + n + 6, x + half, y - high + n + 6, lambda u, v: PAINT["red"][0 if u < x else 1 if u == x else 2])
    return d


def beacon():
    d = Drawing(N, N)
    for side in (-1, 1):
        d.line(32, 40, 32 + side * 15, 57, METAL[0 if side < 0 else 2], 2)
    d.line(32, 40, 32, 58, GRAY, 2)
    d.tube(24, 26, 40, 42, HULL), d.fill(24, 32, 40, 34, lambda x, y: PAINT["red"][0 if x < 28 else 1 if x < 36 else 2])
    d.window(30, 37, 5, 3)
    d.line(32, 25, 32, 14, PALE, 2), d.ball(32, 12, 4, PAINT["red"])
    for r, color in ((10, RED), (16, EMBER), (22, RUST)):
        for n in range(-9, 10):
            for side in (0, math.pi):
                a = side + n * 0.07
                d.dot(32 + r * math.cos(a), 12 + r * math.sin(a), color)
    d.fill(14, 58, 50, 58, BLACK)
    return d


def battery():
    d = Drawing(N, N)
    d.tube(13, 14, 51, 56, [(120, 120, 126), SLATE, (46, 46, 52), COAL])
    d.tube(13, 14, 51, 24, GOLD), d.tube(13, 50, 51, 56, METAL)
    d.tube(24, 7, 40, 13, METAL)
    # A bolt
    for y, left, right in ((27, 32, 37), (28, 31, 36), (29, 31, 36), (30, 30, 35), (31, 30, 35), (32, 29, 34), (33, 28, 38), (34, 28, 37), (35, 31, 36), (36, 30, 35), (37, 30, 34), (38, 29, 33), (39, 29, 32), (40, 28, 31), (41, 28, 30), (42, 27, 29), (43, 27, 28)):
        d.fill(left, y, right, y, lambda x, y: WHITE if x < left + 2 else ICE)
    for n in range(4):
        d.fill(17, 46 - n * 5, 20, 48 - n * 5, SKY if n < 3 else DEEP)
    return d


def toolbox():
    d = Drawing(N, N)
    # A wrench and a screwdriver look out.
    turned(d, 20, 19, 4, 26, 0.35, plain(METAL, 0.2)), ring(d, 24, 9, 6, 3, METAL)
    d.fill(23, 2, 26, 8, lambda x, y: None)
    for y in range(2, 8):
        for x in range(23, 27):
            d.image.putpixel((x, y), (0, 0, 0, 0))
    turned(d, 41, 14, 6, 14, -0.3, plain([GOLD[0], GOLD[1], GOLD[2], GOLD[3]])), turned(d, 45, 25, 2, 14, -0.3, plain(METAL))
    d.box(7, 28, 56, 55, PAINT["red"])
    d.fill(7, 28, 56, 32, lambda x, y: PAINT["red"][0 if y < 30 else 2])
    d.fill(7, 40, 56, 41, WINE)
    for x in (15, 44):
        d.box(x, 36, x + 5, 45, METAL)
    d.box(27, 34, 36, 38, DARK)
    d.fill(24, 46, 39, 50, lambda x, y: WHITE if y < 50 else PALE), d.fill(26, 48, 37, 48, RED)
    d.fill(5, 56, 58, 57, BLACK)
    return d


def comet():
    d = Drawing(N, N)
    # A jar of dust from a tail
    d.tube(18, 8, 46, 15, DARK), d.fill(18, 11, 46, 12, lambda x, y: GRAY if x < 34 else STONE)
    rnd = random.Random(8)
    for y in range(16, 58):
        half = 18 if y > 21 else 13 + (y - 16)
        for x in range(32 - half, 33 + half):
            edge = abs(x - 32) >= half - 1 or y > 55
            if edge:
                d.dot(x, y, ICE if x < 32 else SKY)
            elif y > 34 + 3 * math.sin(x / 4):
                deep = (y - 34) / 24
                d.dot(x, y, rnd.choices((WHITE, ICE, MIST, SKY, BLUE), (3, 3, 3 + 4 * deep, 1 + 6 * deep, 6 * deep))[0])
            else:
                d.dot(x, y, NIGHT if rnd.random() < 0.96 else MIST)
    d.fill(18, 24, 19, 46, WHITE)
    spark(d, 38, 26, 3), spark(d, 27, 30, 2), d.dot(41, 32, WHITE), d.dot(25, 23, ICE)
    return d


def robot():
    d = Drawing(N, N)
    # It sits there and sleeps.
    d.line(32, 12, 32, 6, STONE), d.fill(31, 4, 33, 6, SLATE)
    d.box(18, 12, 46, 30, HULL), d.fill(22, 16, 42, 26, BLACK)
    for x in (25, 35):
        d.fill(x, 21, x + 4, 22, SKY)
    d.box(14, 18, 17, 25, PAINT["blue"]), d.box(47, 18, 50, 25, PAINT["blue"])
    d.fill(28, 31, 36, 32, SLATE)
    d.box(20, 33, 44, 50, PAINT["blue"]), d.fill(27, 37, 37, 45, lambda x, y: PALE if y == 37 else GRAY), d.fill(29, 40, 30, 41, STONE), d.fill(33, 40, 34, 41, STONE)
    d.line(17, 35, 13, 48, GRAY, 3), d.line(45, 35, 48, 48, STONE, 3)
    d.box(11, 48, 17, 53, HULL), d.box(47, 48, 53, 53, HULL)
    d.box(15, 51, 30, 57, HULL), d.box(34, 51, 49, 57, HULL)
    for x, y, size in ((50, 11, 3), (55, 4, 4)):
        d.line(x, y - size, x + size, y - size, MIST), d.line(x + size, y - size, x, y, MIST), d.line(x, y, x + size, y, MIST)
    d.fill(9, 58, 55, 58, BLACK)
    return d


def star_map():
    d = Drawing(N, N)
    # An old chart, rolled up at both ends
    d.fill(11, 12, 52, 52, lambda x, y: NAVY if (x + y) % 9 else DEEP)
    for n in range(15, 52, 9):
        d.line(n, 12, n, 52, BLUE)
    for n in range(17, 52, 9):
        d.line(11, n, 52, n, BLUE)
    path = [(17, 45), (24, 36), (33, 39), (38, 27), (47, 20)]
    for (x0, y0), (x1, y1) in zip(path, path[1:]):
        steps = round(math.hypot(x1 - x0, y1 - y0))
        for i in range(steps):
            if i % 3 < 2:
                d.dot(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, WHITE)
    for x, y in path[1:-1]:
        d.fill(x - 1, y - 1, x + 1, y + 1, ICE)
    d.ball(17, 45, 3, PAINT["blue"]), spark(d, 47, 20, 4, WHITE), d.fill(46, 19, 48, 21, RED)
    for x, y in ((19, 19), (28, 24), (45, 42), (22, 28), (40, 46), (33, 16)):
        d.dot(x, y, MIST)
    for left in (6, 52):
        d.tube(left, 8, left + 6, 56, WOOD), d.tube(left + 1, 5, left + 5, 8, GOLD), d.tube(left + 1, 56, left + 5, 59, GOLD)
    return d


def record():
    d = Drawing(N, N)
    for y in range(N):
        for x in range(N):
            dx, dy = x - 31.5, y - 31.5
            far = math.hypot(dx, dy)
            if far > 27:
                continue
            light = abs(math.sin(math.atan2(dy, dx) + 0.8))
            tone = 0 if light > 0.93 else 1 if light > 0.6 else 2
            if far > 26 or 10 < far < 26 and round(far) % 3 == 0:
                tone += 1
            if far < 10:
                tone = 0 if dx + dy < -5 else 1
            d.dot(x, y, None if far < 2 else GOLD[tone])
    # A sun with rays, and two circles
    for n in range(8):
        a = n * math.pi / 4 + 0.2
        d.line(31.5 + 4 * math.cos(a), 31.5 + 4 * math.sin(a), 31.5 + 8 * math.cos(a), 31.5 + 8 * math.sin(a), WOOD[1])
    spark(d, 16, 17, 4), spark(d, 47, 45, 2)
    return d


def engine():
    d = Drawing(N, N)
    d.tube(24, 5, 40, 14, METAL), d.fill(20, 14, 44, 16, lambda x, y: PALE if y == 14 else STONE)
    d.tube(22, 17, 42, 28, PAINT["red"]), d.fill(22, 22, 42, 23, lambda x, y: WHITE if x < 34 else PALE)
    for x in (16, 45):
        d.tube(x, 10, x + 4, 28, GOLD), d.line(x + 2, 28, 32 + (x - 30) // 4, 33, STONE, 2)
    d.tube(27, 29, 37, 33, DARK)
    for y in range(34, 58):
        half = 6 + 13 * math.sqrt((y - 34) / 24)
        for x in range(math.ceil(32 - half), math.floor(32 + half) + 1):
            side = (x - 32) / half
            tone = 1 if side < -0.75 else 0 if side < -0.3 else 1 if side < 0.25 else 2 if side < 0.7 else 3
            d.dot(x, y, METAL[min(3, tone + (1 if (y - 34) % 6 == 5 else 0))])
    d.fill(13, 57, 51, 58, COAL)
    return d


def rim(image):
    """The thin light at the bottom right."""
    out = image.copy()
    for y in range(N):
        for x in range(N):
            # Not on thin lines.
            if x and y and image.getpixel((x, y))[3] and image.getpixel((x - 1, y))[3] and image.getpixel((x, y - 1))[3] and sum(image.getpixel((x, y))[:3]) > 60:
                right = x + 1 >= N or not image.getpixel((x + 1, y))[3]
                below = y + 1 >= N or not image.getpixel((x, y + 1))[3]
                if right and (below or x > 40) or below and x > 36:
                    out.putpixel((x, y), (*AZURE, 255))
    return out


DRAW = [satellite, crate, ice, rover, seeds, sail, meteorite, beacon, battery, toolbox, comet, robot, star_map, record, engine]

if __name__ == "__main__":
    sheet = Image.new("RGBA", (N * len(DRAW), N))
    for i, draw in enumerate(DRAW):
        sheet.paste(rim(draw().image), (i * N, 0))
    colors = sheet.getcolors(4096)
    assert len(colors) <= 256, len(colors)
    sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(Path(__file__).with_name("salvage.png"), optimize=True)
    print("salvage", sheet.size, len(colors), "colors")
