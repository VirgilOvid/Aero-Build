"""Draws the finds of the atlas (../finds.mjs), 48 by 48 pixels each, into finds.png.

    python space/art/finds.py        (needs Pillow)

They use the helpers and the colors of draw.py. finds.json says where each one is.
"""
import json
import math
import random
from pathlib import Path

from PIL import Image

from draw import (
    AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE,
    ball, line, noise, ring, rock,
)

N = 48
MID = (N - 1) / 2
BLUSH, ROSE, CLAY, BLOOD = (253, 213, 211), (250, 140, 135), (135, 7, 0), (36, 2, 0)
GRAYS = [PALE, GRAY, GRAY, STONE, SLATE, COAL]
BRIGHT = [WHITE, WHITE, PALE, PALE, GRAY, STONE, SLATE]
DARK = [GRAY, STONE, SLATE, SLATE, COAL, (14, 14, 18)]
ICY = [WHITE, ICE, ICE, MIST, SKY, BLUE, NAVY]
REDS = [ROSE, RED, EMBER, RUST, CLAY, BLOOD]
RUSTY = [BLUSH, ROSE, RED, RUST, WINE, BLOOD]
BLUES = [MIST, SKY, AZURE, BLUE, NAVY, NIGHT]


def new():
    return Image.new("RGBA", (N, N))


def dot(image, x, y, color):
    if 0 <= x < N and 0 <= y < N:
        image.putpixel((int(x), int(y)), (*color, 255))


def on(image, x, y):
    return 0 <= x < N and 0 <= y < N and image.getpixel((int(x), int(y)))[3] > 0


# --- Worlds -----------------------------------------------------------------------------

def crater(image, cx, cy, r, light, dark, rays=0, seed=1):
    """A round hole: its shadow is at the side of the light."""
    rnd = random.Random(seed)
    for n in range(rays):
        turn = math.tau * n / rays + rnd.uniform(-0.2, 0.2)
        for far in range(int(r), int(rnd.uniform(2.5, 6) * r)):
            x, y = cx + far * math.cos(turn), cy + far * math.sin(turn)
            if on(image, x, y) and (far % 3 or far < 2 * r):
                dot(image, x, y, light)
    for y in range(N):
        for x in range(N):
            d = math.hypot(x - cx, y - cy)
            if d <= r and on(image, x, y):
                side = (x - cx) + (y - cy)
                if d > r - 1.1:
                    dot(image, x, y, light if side > 0 else dark)
                elif d < r * 0.55 or side < -r * 0.3:
                    dot(image, x, y, dark)


def world(seed, tones, r=20, rough=0.16, size=11, rim=ICE, holes=(), skin=None, over=None):
    """`holes` are craters as (x, y, radius) from -1 to 1."""
    def draw():
        image = new()
        ball(image, MID, MID, r, tones, rim, seed, rough=rough, size=size, skin=skin and skin(seed))
        for hx, hy, hr in holes:
            crater(image, MID + hx * r, MID + hy * r, hr * r, tones[1], tones[-2])
        if over:
            over(image)
        return image
    return draw


def scars(count, seed, r=20, big=0.16):
    """Many craters, none near the edge."""
    rnd = random.Random(seed)
    out = []
    while len(out) < count:
        x, y = rnd.uniform(-0.8, 0.8), rnd.uniform(-0.8, 0.8)
        size = rnd.uniform(0.07, big)
        if math.hypot(x, y) + size < 0.88 and all(math.hypot(x - a, y - b) > size + c for a, b, c in out):
            out.append((x, y, size))
    return out


def patches(colors, size, limit, where=lambda dx, dy: 0):
    """Land of another color, where the noise is high."""
    def skin(seed):
        wave = noise(seed + 500)
        def paint(dx, dy, tone, color):
            return colors[min(tone, len(colors) - 1)] if wave(dx * 20 + 3, dy * 20, size) + where(dx, dy) > limit else color
        return paint
    return skin


def bands(colors, count, wobble=0.12, turn=0.0):
    """Clouds in stripes."""
    def skin(seed):
        wave = noise(seed + 900)
        def paint(dx, dy, tone, color):
            across = dy * math.cos(turn) + dx * math.sin(turn) + wobble * wave(dx * 20, dy * 30, 9)
            return colors[min(tone, len(colors) - 1)] if math.sin(across * count * math.pi) > 0.25 else color
        return paint
    return skin


def cracks(color, seed, count=9, r=20):
    """Long lines over the ice."""
    def over(image):
        rnd = random.Random(seed)
        for _ in range(count):
            turn, off, bend = rnd.uniform(0, math.pi), rnd.uniform(-0.6, 0.6) * r, rnd.uniform(-0.25, 0.25)
            for t in range(-r, r + 1):
                u, v = t, off + bend * t * t / r
                x, y = MID + u * math.cos(turn) - v * math.sin(turn), MID + u * math.sin(turn) + v * math.cos(turn)
                if math.hypot(x - MID, y - MID) < r - 1.5:
                    dot(image, round(x), round(y), color)
    return over


def lump(seed, tones, r=17, wide=1.0, turn=0.0, holes=0, over=None):
    """An asteroid or a small moon, longer than it is wide."""
    def draw():
        big = Image.new("RGBA", (N, N))
        rock(big, MID, MID, r, seed, tones)
        image = big
        if wide != 1 or turn:
            image = new()
            c, s = math.cos(turn), math.sin(turn)
            for y in range(N):
                for x in range(N):
                    u, v = (x - MID) * c + (y - MID) * s, -(x - MID) * s + (y - MID) * c
                    a, b = round(MID + u), round(MID + v * wide)
                    if on(big, a, b):
                        image.putpixel((x, y), big.getpixel((a, b)))
        rnd = random.Random(seed)
        for _ in range(holes):
            for _try in range(40):
                x, y, size = rnd.uniform(8, 40), rnd.uniform(8, 40), rnd.uniform(1.6, 3.6)
                if all(on(image, x + a * size * 1.7, y + b * size * 1.7) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    crater(image, x, y, size, tones[0], tones[-2])
                    break
        if over:
            over(image)
        return image
    return draw


# --- Stars ------------------------------------------------------------------------------

def star(seed, colors, r=9, glow=17, rays=0, at=(MID, MID), image=None, spots=True):
    """`colors`: core, body, edge and glow."""
    core, body, edge, far = colors
    def draw():
        out = image or new()
        wave = noise(seed)
        cx, cy = at
        for y in range(N):
            for x in range(N):
                d = math.hypot(x - cx, y - cy)
                if d <= r:
                    light = 1 - d / r + (0.22 * wave(x, y, 4) if spots else 0)
                    dot(out, x, y, core if light > 0.45 else body if light > 0.14 else edge)
                elif d < glow:
                    fade = (d - r) / (glow - r) + 0.12 * wave(x, y, 5)
                    if fade < 0.35 and (x + y) % 2 == 0 or fade < 0.75 and x % 2 == 0 and y % 2 == 0 or fade < 1 and x % 4 == 0 and y % 4 == 0:
                        dot(out, x, y, far)
        for n in range(rays):
            turn = math.tau * n / rays
            for step in range(int(r) + 1, int(glow * 1.3)):
                x, y = cx + step * math.cos(turn), cy + step * math.sin(turn)
                near = step < (r + glow) / 2
                if near or step % 2 == 0:
                    dot(out, round(x), round(y), core if near else far)
        return out
    return draw


HOT = (WHITE, ICE, MIST, SKY)
WHITISH = (WHITE, WHITE, ICE, MIST)
COOL = (BLUSH, ROSE, RED, RUST)
DWARF = (ROSE, RED, RUST, CLAY)
SUNNY = (WHITE, BLUSH, ROSE, RED)


def pair(*stars, path=None):
    """Two or more stars together."""
    def draw():
        image = new()
        if path:
            ring(image, MID, MID, *path, STONE, True, 1)
            ring(image, MID, MID, *path, STONE, False, 1)
        for seed, colors, r, glow, at in stars:
            star(seed, colors, r, glow, at=at, image=image)()
        return image
    return draw


def squeezed(draw, high):
    """Flat at the poles."""
    def out():
        image, big = new(), draw()
        for y in range(N):
            v = round(MID + (y - MID) / high)
            for x in range(N):
                if on(big, x, v):
                    image.putpixel((x, y), big.getpixel((x, v)))
        return image
    return out


def with_dust(draw, wide, high, turn, color):
    def out():
        image = new()
        ring(image, MID, MID, wide, high, turn, color, False, 2)
        top = draw()
        image.paste(top, (0, 0), top)
        ring(image, MID, MID, wide, high, turn, color, True, 2)
        return image
    return out


# --- Comets -----------------------------------------------------------------------------

def comet(seed, r, turn, length=38, wide=9, tails=1, tones=ICY, tail=(ICE, MIST, SKY, BLUE), at=(13, 35), bent=0.0, core=True):
    def draw():
        image = new()
        wave = noise(seed)
        cx, cy = at
        for k in range(tails):
            angle = math.radians(turn + k * 17)
            c, s = math.cos(angle), math.sin(angle)
            for y in range(N):
                for x in range(N):
                    along, across = (x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c
                    long = length * (1 - 0.25 * k)
                    if not 0 < along < long:
                        continue
                    across -= bent * along * along / long
                    width = wide * (0.45 + 0.6 * along / long) * (1 - 0.35 * k)
                    if abs(across) > width:
                        continue
                    fade = along / long + 0.45 * abs(across) / width + 0.2 * wave(x, y, 5)
                    if fade < 0.4 or fade < 0.75 and (x + y) % 2 == 0 or fade < 1.15 and x % 2 == 0 and y % 2 == 0:
                        dot(image, x, y, tail[0] if fade < 0.2 else tail[1] if fade < 0.42 else tail[2] if fade < 0.72 else tail[3])
        if core:
            rock(image, cx, cy, r, seed, tones)
        return image
    return draw


def pieces():
    image = new()
    for n in range(8):
        x, y = 5 + n * 5.4, 40 - n * 4.7
        part = comet(40 + n, 2.6 if n in (2, 4) else 1.9, -80, 13, 3, at=(x, y))()
        image.paste(part, (0, 0), part)
    return image


def shower(seed, tones):
    """A comet and the shooting stars from its dust."""
    def draw():
        image = comet(seed, 5, -40, 30, 6, at=(9, 24), tones=tones)()
        rnd = random.Random(seed)
        for _ in range(7):
            x, y, long = rnd.uniform(8, 38), rnd.uniform(30, 40), rnd.randint(4, 7)
            for i in range(long):
                dot(image, x + i, y + i * 0.8, WHITE if i > long - 3 else MIST if i > 1 else BLUE)
        return image
    return draw


# --- Clouds and galaxies ----------------------------------------------------------------

def field(image, seed, count, colors=(WHITE, ICE, MIST, ROSE)):
    rnd = random.Random(seed)
    for _ in range(count):
        dot(image, rnd.randrange(N), rnd.randrange(N), rnd.choice(colors))


def spark(image, x, y, color=WHITE, long=2):
    for i in range(-long, long + 1):
        dot(image, x + i, y, color if abs(i) < 2 else MIST)
        dot(image, x, y + i, color if abs(i) < 2 else MIST)


def cloud(seed, colors, shape, size=9, stars=14, over=None):
    """Gas. `shape(dx, dy)` says how thick it is, `colors` go from thick to thin."""
    def draw():
        image = new()
        wave, fine = noise(seed), noise(seed + 77)
        for y in range(N):
            for x in range(N):
                dx, dy = (x - MID) / MID, (y - MID) / MID
                much = shape(dx, dy) + 0.5 * wave(x, y, size) + 0.22 * fine(x, y, 3.5)
                if much <= 0:
                    continue
                part = min(len(colors) - 1, int((1 - min(1, much)) * len(colors)))
                if part < len(colors) - 2 or (x + y) % 2 == 0 and part < len(colors) - 1 or x % 2 == 0 and y % 2 == 0:
                    dot(image, x, y, colors[part])
        field(image, seed, stars)
        if over:
            over(image)
        return image
    return draw


def shell(inner, outer, flat=1.0, turn=0.0, power=1.1):
    """A ring of gas around a dying star."""
    def shape(dx, dy):
        c, s = math.cos(turn), math.sin(turn)
        d = math.hypot(dx * c + dy * s, (-dx * s + dy * c) / flat)
        middle, half = (inner + outer) / 2, (outer - inner) / 2
        return power * (1 - abs(d - middle) / half) - 0.05
    return shape


def blob(r=0.75, power=1.0, x=0.0, y=0.0, flat=1.0):
    return lambda dx, dy: power * (1 - math.hypot(dx - x, (dy - y) / flat) / r)


def swarm(seed, count, r, colors, tight=2.0, bright=0, at=(MID, MID)):
    """A cluster of stars."""
    def draw():
        image = new()
        rnd = random.Random(seed)
        for _ in range(count):
            turn, far = rnd.uniform(0, math.tau), r * rnd.random() ** tight
            dot(image, round(at[0] + far * math.cos(turn)), round(at[1] + far * math.sin(turn)), rnd.choice(colors))
        for _ in range(bright):
            turn, far = rnd.uniform(0, math.tau), r * 0.8 * rnd.random()
            spark(image, round(at[0] + far * math.cos(turn)), round(at[1] + far * math.sin(turn)), WHITE, rnd.choice((2, 3)))
        return image
    return draw


def spiral(seed, arms=2, wind=3.1, flat=0.6, turn=-0.4, r=22, bulge=0.2, colors=(WHITE, ICE, MIST, SKY, BLUE), core=(WHITE, BLUSH), loose=0.34, over=None):
    def draw():
        image = new()
        wave = noise(seed)
        c, s = math.cos(turn), math.sin(turn)
        for y in range(N):
            for x in range(N):
                u, v = (x - MID) * c + (y - MID) * s, (-(x - MID) * s + (y - MID) * c) / flat
                d = math.hypot(u, v) / r
                if d > 1:
                    continue
                if d < bulge:
                    dot(image, x, y, core[0] if d < bulge * 0.6 else core[1])
                    continue
                phase = arms * (math.atan2(v, u) - wind * math.log(d + 0.12)) / math.tau % 1
                near = 1 - abs(phase - 0.5) * 2 / (loose * 2)
                much = near * (1.15 - d) + 0.3 * wave(x, y, 3)
                if much > 0.55:
                    dot(image, x, y, colors[0] if d < 0.4 else colors[1])
                elif much > 0.3:
                    dot(image, x, y, colors[2] if d < 0.6 else colors[3])
                elif much > 0.05 and (x + y) % 2 == 0:
                    dot(image, x, y, colors[3])
                elif x % 2 == 0 and y % 2 == 0 and d < 0.95 and much > -0.5:
                    dot(image, x, y, colors[4])
        field(image, seed, 8)
        if over:
            over(image)
        return image
    return draw


def edge_on(seed, r=22, flat=0.3, bulge=8, turn=-0.12, dust=COAL, colors=(WHITE, ICE, MIST, SKY)):
    """A galaxy from the side, with its band of dust."""
    def draw():
        image = new()
        c, s = math.cos(turn), math.sin(turn)
        for y in range(N):
            for x in range(N):
                u, v = (x - MID) * c + (y - MID) * s, -(x - MID) * s + (y - MID) * c
                disc, ballish = math.hypot(u / r, v / (r * flat)), math.hypot(u / bulge / 1.7, v / bulge)
                d = min(disc, ballish)
                if d < 1:
                    part = int(d * len(colors))
                    if part < len(colors) - 1 or (x + y) % 2 == 0:
                        dot(image, x, y, colors[part])
                if disc < 1 and abs(v - 1.6 * (1 - (u / r) ** 2)) < 1.4:
                    dot(image, x, y, dust)
        field(image, seed, 8)
        return image
    return draw


def glow(seed, colors, r=20, flat=1.0, over=None, stars=10):
    def draw():
        image = new()
        for y in range(N):
            for x in range(N):
                d = math.hypot(x - MID, (y - MID) / flat) / r
                if d < 1:
                    part = d * len(colors)
                    # Between two colors, a checkered edge.
                    i = int(part) + (1 if part % 1 > 0.6 and (x + y) % 2 == 0 else 0)
                    if i < len(colors) and (i < len(colors) - 1 or (x + y) % 2 == 0):
                        dot(image, x, y, colors[i])
        field(image, seed, stars)
        if over:
            over(image)
        return image
    return draw


# --- The ones that need something of their own ------------------------------------------

def olympus():
    image = world(31, REDS, holes=[(-0.62, 0.1, 0.08), (-0.45, 0.42, 0.08), (-0.6, -0.25, 0.07)])()
    crater(image, 29, 20, 9, ROSE, CLAY)
    for y in range(N):
        for x in range(N):
            d = math.hypot(x - 29, y - 20)
            if d < 7.6:
                dot(image, x, y, BLUSH if x + y < 45 else ROSE if d < 5.5 else RED)
    crater(image, 29, 20, 2.6, BLUSH, CLAY)
    return image


def valles():
    image = world(32, REDS, holes=[(-0.1, 0.55, 0.12), (0.3, -0.55, 0.12)])()
    wave = noise(8)
    for x in range(8, 41):
        y = 24 + 2.4 * wave(x, 3, 6) - (x - 24) * 0.12
        half = 2.4 - abs(x - 24) * 0.09 + 0.8 * wave(x, 40, 3)
        for v in range(round(y - half), round(y + half) + 1):
            dot(image, x, v, BLOOD if v < y + half - 1 else ROSE)
    return image


def tranquility():
    image = world(33, [WHITE, PALE, PALE, GRAY, STONE, SLATE], rough=0.1, holes=[(-0.55, 0.5, 0.12), (0.1, 0.72, 0.1), (-0.72, -0.05, 0.08)])()
    wave = noise(12)
    for y in range(N):
        for x in range(N):
            for cx, cy, r in ((28, 21, 8), (21, 15, 6), (34, 28, 5)):
                if math.hypot(x - cx, y - cy) + 2 * wave(x, y, 5) < r and math.hypot(x - MID, y - MID) < 18:
                    dot(image, x, y, SLATE if x + y > 44 else STONE)
    for y in range(6):
        dot(image, 28, 18 + y, WHITE)
    for y in range(3):
        for x in range(4):
            dot(image, 29 + x, 18 + y, RED)
    return image


def aitken():
    image = world(34, GRAYS, holes=scars(6, 3, big=0.12))()
    for y in range(N):
        for x in range(N):
            d = math.hypot(x - MID, (y - 34) * 1.25)
            if d < 12 and on(image, x, y):
                dot(image, x, y, SLATE if d > 10.8 and y < 34 else GRAY if d > 10.8 else COAL if (x * 3 + y * 5) % 11 == 0 else SLATE)
    return image


def jezero():
    image = world(35, REDS, r=20, holes=[(-0.5, -0.4, 0.12)])()
    crater(image, 27, 26, 11, ROSE, CLAY)
    for y in range(N):
        for x in range(N):
            if math.hypot(x - 27, y - 26) < 9.6:
                dot(image, x, y, RUST if (x + 2 * y) % 7 else RED)
    # The river that came in, and its fan.
    for i in range(12):
        dot(image, 8 + i, 17 + i // 3 + (i % 4 == 0), BLUSH)
    for n in range(-3, 4):
        for i in range(8 - abs(n)):
            dot(image, 20 + i, 21 + round(i * (0.45 + n * 0.17)), BLUSH if i % 3 else ROSE)
    return image


def gale():
    image = world(36, REDS, holes=[(-0.6, 0.35, 0.12), (0.5, 0.62, 0.1), (0.62, -0.4, 0.08)])()
    crater(image, 23, 23, 11, BLUSH, CLAY)
    for y in range(N):
        for x in range(N):
            d = math.hypot(x - 23, y - 23)
            if d < 9.6:
                dot(image, x, y, CLAY)
            if d < 5.5:
                dot(image, x, y, BLUSH if x + y < 44 else ROSE if x + y < 49 else RED)
    return image


def caloris():
    image = world(37, GRAYS, holes=scars(7, 5, big=0.1))()
    for r, color in ((12, PALE), (11, STONE), (9, GRAY), (8, STONE), (5.5, GRAY), (4.6, SLATE)):
        for y in range(N):
            for x in range(N):
                if math.hypot(x - 21, y - 20) < r and on(image, x, y):
                    dot(image, x, y, color)
    return image


def maxwell():
    image = world(38, RUSTY, rough=0.3, size=8)()
    for cx, base, high in ((17, 30, 13), (29, 31, 17), (24, 33, 10)):
        for i in range(high):
            for x in range(-i * 2 // 3, i * 2 // 3 + 1):
                dot(image, cx + x, base - high + i, (WHITE if i < 5 else BLUSH) if x < 0 else (PALE if i < 4 else CLAY))
    return image


def cone(image, x0, y0, turn, seed, long=17, colors=(WHITE, ICE, MIST, SKY)):
    """A fountain."""
    rnd = random.Random(seed)
    for _ in range(120):
        far, off = rnd.random() * long, rnd.gauss(0, 0.16)
        x, y = x0 + far * math.cos(turn + off), y0 + far * math.sin(turn + off)
        dot(image, round(x), round(y), colors[min(3, int(far / long * 4))])


def enceladus():
    image = new()
    for i, x in enumerate((17, 23, 29)):
        cone(image, x, 34, math.pi / 2 + (1 - i) * 0.22, i, 14)
    top = world(41, BRIGHT[:4] + [ICE, MIST, SKY], r=16, over=None)()
    image.paste(top, (0, -5), top)
    for x0, y0, x1, y1 in ((14, 28, 19, 33), (20, 27, 24, 34), (27, 27, 30, 33)):
        line_on(image, x0, y0, x1, y1, AZURE)
    return image


def line_on(image, x0, y0, x1, y1, color):
    steps = max(abs(x1 - x0), abs(y1 - y0), 1)
    for i in range(steps + 1):
        dot(image, round(x0 + (x1 - x0) * i / steps), round(y0 + (y1 - y0) * i / steps), color)


def io():
    image = new()
    cone(image, 34, 11, -math.pi / 4, 3, 13, (WHITE, ROSE, RED, RUST))
    top = world(42, [WHITE, BLUSH, BLUSH, ROSE, RED, CLAY], r=18, rough=0.25, size=7, holes=())()
    image.paste(top, (0, 0), top)
    rnd = random.Random(4)
    for x, y in ((17, 17), (27, 22), (19, 30), (31, 31), (24, 12), (34, 20), (13, 25)):
        for _ in range(26):
            a, b = x + rnd.gauss(0, 1.5), y + rnd.gauss(0, 1.1)
            if math.hypot(a - MID, b - MID) < 16:
                dot(image, round(a), round(b), rnd.choice((EMBER, RUST, CLAY)))
        dot(image, x, y, BLOOD)
        dot(image, x + 1, y, BLOOD)
    return image


def iapetus():
    def skin(seed):
        wave = noise(seed)
        def paint(dx, dy, tone, color):
            return [SLATE, SLATE, COAL, COAL, COAL, (14, 14, 18), (14, 14, 18)][tone] if dx * 0.9 + 0.35 * dy + 0.3 * wave(dx * 20, dy * 20, 6) < 0.02 else color
        return paint
    image = world(43, BRIGHT, skin=skin, holes=[(0.45, 0.1, 0.13), (0.3, 0.55, 0.1)])()
    for x in range(5, 24):
        dot(image, x, 25 - (x - 14) // 9, GRAY)
    return image


def tethys():
    image = world(44, BRIGHT, holes=[(0.35, -0.2, 0.28)] + scars(4, 9, big=0.1)[:3])()
    for i in range(36):
        y = 5 + i
        x = 17 + 5 * math.sin(i / 11) - i * 0.1
        for w in range(3):
            if math.hypot(x + w - MID, y - MID) < 19:
                dot(image, round(x) + w, y, SLATE if w < 2 else WHITE)
    return image


def dione():
    image = world(45, BRIGHT, holes=[(-0.4, -0.35, 0.13), (-0.2, 0.5, 0.15)])()
    rnd = random.Random(5)
    for _ in range(9):
        x, y, turn = rnd.uniform(22, 30), rnd.uniform(14, 34), rnd.uniform(-1.1, 0.8)
        for i in range(rnd.randint(8, 15)):
            a, b = x + i * math.cos(turn), y + i * math.sin(turn)
            if math.hypot(a - MID, b - MID) < 18.5:
                dot(image, round(a), round(b), WHITE)
                dot(image, round(a), round(b) + 1, STONE)
    return image


def pan():
    image = new()
    rock(image, MID, 22, 13, 6, [WHITE, PALE, PALE, GRAY, STONE, SLATE])
    # The ridge around its middle.
    for y in range(N):
        for x in range(N):
            d = math.hypot((x - MID) / 22, (y - 26) / 5.2)
            if d < 1:
                dot(image, x, y, WHITE if y < 24 else PALE if y < 27 else GRAY if y < 29 else STONE)
    return image


def waves(moon, gap):
    """Rings of Saturn with a moon in between."""
    def draw():
        image = new()
        for y in range(N):
            for x in range(N):
                up = 24 - gap - y
                down = y - 24 - gap
                push = 2.6 * math.exp(-abs(x - 24) / 13) * math.sin((x - 24) / 2.6)
                if up + (push if x < 24 else 0) > 0 or down - (push if x > 24 else 0) > 0:
                    tone = (y * 7 + (y // 3) * 5) % 9
                    dot(image, x, y, [PALE, GRAY, STONE, SLATE, GRAY, PALE, STONE, COAL, SLATE][tone])
        rock(image, 24, 24, moon, 5, BRIGHT)
        return image
    return draw


def fring():
    image = new()
    for x in range(N):
        y = 33 - x * 0.18 + 1.5 * math.sin(x / 4)
        for k, color in enumerate((WHITE, PALE, GRAY)):
            dot(image, x, round(y) + k, color)
        if x % 9 < 4:
            for i in range(9):
                dot(image, x + i // 2, round(y) - 3 - i, [PALE, GRAY, STONE, SLATE][min(3, i // 2)] if i % 2 == x % 2 else COAL)
    top = lump(8, BRIGHT, r=11, wide=1.6, turn=-0.3, holes=3)()
    image.paste(top, (0, 12 - 24 + 4), top)
    return image


def janus():
    image = new()
    ring(image, MID, 60, 46, 40, 0, STONE, False, 1.4)
    ring(image, MID, 60, 40, 33, 0, STONE, False, 1.4)
    for x, y, r, seed in ((15, 21, 9, 3), (34, 29, 6.5, 9)):
        rock(image, x, y, r, seed, BRIGHT)
        crater(image, x - 1, y + 1, r * 0.25, WHITE, STONE)
    return image


def hyperion():
    image = lump(12, [BLUSH, PALE, GRAY, STONE, SLATE, COAL], r=18, wide=1.25, turn=0.5)()
    rnd = random.Random(2)
    for _ in range(90):
        x, y, r = rnd.uniform(4, 44), rnd.uniform(6, 42), rnd.uniform(1.4, 2.9)
        if all(on(image, x + a * r, y + b * r) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            crater(image, x, y, r, PALE, COAL)
    return image


def ida():
    image = lump(14, GRAYS, r=15, wide=1.75, turn=0.35, holes=5)()
    moved = new()
    moved.paste(image, (-4, 4), image)
    rock(moved, 40, 10, 3.2, 3, BRIGHT)
    return moved


def dimorphos():
    image = new()
    rock(image, 18, 25, 11, 5, GRAYS)
    rnd = random.Random(6)
    for _ in range(90):
        turn, far = rnd.gauss(0.1, 0.55), rnd.uniform(9, 30)
        x, y = 18 + far * math.cos(turn), 25 + far * math.sin(turn)
        dot(image, round(x), round(y), rnd.choice((WHITE, ICE, PALE, ROSE)) if far < 20 else rnd.choice((GRAY, STONE)))
    for i in range(9):
        dot(image, 47 - i, 27 - i // 4, SKY if i > 6 else BLUE)
    spark(image, 29, 25, WHITE, 3)
    return image


def itokawa():
    image = new()
    rock(image, 16, 27, 10, 3, GRAYS)
    rock(image, 31, 22, 13, 5, GRAYS)
    return image


def eros():
    image = lump(9, [BLUSH, ROSE, GRAY, STONE, SLATE, COAL], r=20, wide=2.0, turn=-0.5, holes=5)()
    return image


def hartley():
    image = new()
    for n, turn in enumerate((-0.9, -0.5, 2.4, 1.3)):
        cone(image, *((34, 16) if n < 2 else (14, 31)), turn, n + 5, 13)
    rock(image, 33, 18, 8.5, 6, GRAYS)
    rock(image, 15, 31, 7, 9, GRAYS)
    for i in range(16):
        for w in range(-3, 4):
            dot(image, 17 + i, round(30 - i * 0.72) + w, [PALE, GRAY, GRAY, STONE, STONE, SLATE, COAL][w + 3])
    return image


def chury():
    image = new()
    cone(image, 30, 14, -0.9, 2, 16)
    cone(image, 26, 17, -1.5, 3, 14)
    rock(image, 30, 19, 8, 6, GRAYS)
    rock(image, 19, 31, 11.5, 4, GRAYS)
    for w in range(6):
        line_on(image, 22 + w, 22, 26 + w, 27, STONE if w < 3 else SLATE)
    return image


def tempel():
    image = lump(21, DARK, r=17, holes=3)()
    cone(image, 29, 20, -0.8, 5, 20, (WHITE, WHITE, ICE, MIST))
    crater(image, 28, 21, 3.4, WHITE, COAL)
    spark(image, 28, 21, WHITE, 4)
    return image


def arrokoth():
    image = new()
    tones = [ROSE, RED, RUST, RUST, WINE, BLOOD]
    rock(image, 17, 29, 14, 4, tones)
    rock(image, 34, 17, 9.5, 8, tones)
    for i in range(-5, 6):
        for w in range(2):
            dot(image, 27 + round(i * 0.55) + w, 22 + round(i * 0.8), BLUSH)
    crater(image, 35, 16, 4, ROSE, CLAY)
    return image


def egg(seed, tones, wide=1.6, turn=-0.4, over=None, ringed=None):
    def draw():
        image = new()
        if ringed:
            ring(image, MID, MID, *ringed, GRAY, False, 1.4)
        big = world(seed, tones, r=20)()
        c, s = math.cos(turn), math.sin(turn)
        for y in range(N):
            for x in range(N):
                u, v = (x - MID) * c + (y - MID) * s, -(x - MID) * s + (y - MID) * c
                a, b = round(MID + u), round(MID + v * wide)
                if on(big, a, b):
                    image.putpixel((x, y), big.getpixel((a, b)))
        if ringed:
            ring(image, MID, MID, *ringed, PALE, True, 1.4)
        if over:
            over(image)
        return image
    return draw


def ringed(draw, wide, high, turn, color=PALE, back=GRAY, second=None):
    def out():
        image = new()
        for w, h in ((wide, high),) + (((wide + second, high + second * high / wide),) if second else ()):
            ring(image, MID, MID, w, h, turn, back, False, 1.4)
        top = draw()
        image.paste(top, (0, 0), top)
        for w, h in ((wide, high),) + (((wide + second, high + second * high / wide),) if second else ()):
            ring(image, MID, MID, w, h, turn, color, True, 1.4)
        return image
    return out


def and_moon(draw, x, y, r, tones, seed=3):
    def out():
        image = draw()
        for v in range(N):
            for u in range(N):
                if math.hypot(u - x, v - y) < r + 1.4:
                    image.putpixel((u, v), (0, 0, 0, 0))
        rock(image, x, y, r, seed, tones)
        return image
    return out


def before(draw, colors, r, at, seed=1, glow_to=1.5):
    """A planet with its star behind it."""
    def out():
        image = star(seed, colors, r, r * glow_to, at=at)()
        top = draw()
        for y in range(N):
            for x in range(N):
                if on(top, x, y):
                    image.putpixel((x, y), top.getpixel((x, y)))
        return image
    return out


def small(draw, x, y):
    """The same drawing somewhere else."""
    def out():
        image, top = new(), draw()
        image.paste(top, (round(x - MID), round(y - MID)), top)
        return image
    return out


def suns2():
    image = new()
    star(3, SUNNY, 7, 12, at=(13, 13), image=image)()
    star(5, DWARF, 3.6, 7, at=(28, 9), image=image)()
    top = small(world(71, BLUES, r=13, skin=bands([WHITE, ICE, MIST, SKY, BLUE, NAVY], 3)), 31, 32)()
    image.paste(top, (0, 0), top)
    return image


def wasp():
    image = star(4, SUNNY, 11, 17, at=(6, 10))()
    rnd = random.Random(8)
    for i in range(60):
        t = rnd.random()
        dot(image, round(24 - t * 12), round(25 - t * 11 + rnd.gauss(0, 1.4)), rnd.choice((ROSE, RED, BLUSH)))
    top = egg(72, REDS, 1.3, 0.75)()
    shrunk = top.resize((34, 34), Image.NEAREST)
    image.paste(shrunk, (14, 14), shrunk)
    return image


def pulsar():
    image = new()
    for turn in (-0.9, math.pi - 0.9):
        for far in range(3, 30):
            for off in range(-(far // 7), far // 7 + 1):
                x, y = 15 + far * math.cos(turn) - off * math.sin(turn), 16 + far * math.sin(turn) + off * math.cos(turn)
                if (round(x) + round(y)) % 2 == 0 or far < 9:
                    dot(image, round(x), round(y), ICE if far < 9 else SKY if far < 18 else BLUE)
    star(2, HOT, 3.4, 7, at=(15, 16), image=image)()
    top = small(world(73, DARK, r=12, holes=scars(5, 8)), 33, 34)()
    image.paste(top, (0, 0), top)
    return image


def transit():
    image = star(6, SUNNY, 21, 23.5)()
    top = small(world(74, [SLATE, COAL, COAL, (14, 14, 18), (14, 14, 18)], r=7, rim=SKY), 29, 20)()
    image.paste(top, (0, 0), top)
    return image


def seven():
    image = star(9, DWARF, 7, 12, at=(5, 24))()
    for i, (x, r) in enumerate(((15, 1.4), (19, 1.4), (23, 1.2), (31, 7), (41, 1.7), (45, 1.6))):
        if r > 5:
            top = small(world(75, ICY, r=7, skin=patches([STONE, STONE, SLATE, SLATE, COAL, COAL, COAL], 6, 0.1)), x, 24)()
            image.paste(top, (0, 0), top)
        else:
            rock(image, x, 24 + (i % 2) * 3 - 1, r + 0.6, i + 2, BRIGHT)
    return image


def pleiades():
    image = cloud(81, [SKY, BLUE, BLUE, NAVY, DEEP], blob(0.95, 0.75), 7, 26)()
    for x, y, long in ((24, 20, 4), (15, 15, 3), (13, 24, 3), (22, 30, 3), (34, 25, 3), (37, 33, 3), (28, 11, 2)):
        for v in range(N):
            for u in range(N):
                d = math.hypot(u - x, v - y)
                if d < 4.2 and (u + v) % 2 == 0:
                    dot(image, u, v, MIST if d < 3 else SKY)
        spark(image, x, y, WHITE, long)
        for a in (0, 1):
            for b in (0, 1):
                dot(image, x + a, y + b, WHITE)
    return image


def horsehead():
    image = cloud(82, [ROSE, RED, EMBER, RUST, WINE], lambda dx, dy: 0.95 - 0.35 * abs(dy), 10, 14)()
    rows = {8: (22, 27), 9: (20, 29), 10: (18, 31), 11: (16, 32), 12: (14, 33), 13: (13, 34), 14: (12, 34), 15: (12, 35), 16: (12, 35), 17: (13, 35), 18: (15, 35), 19: (20, 36), 20: (22, 36), 21: (23, 36), 22: (23, 37), 23: (23, 37), 24: (22, 37), 25: (22, 38), 26: (21, 38), 27: (20, 39), 28: (19, 40)}
    for y, (a, b) in rows.items():
        for x in range(a, b + 1):
            dot(image, x, y + 2, BLOOD if x < b - 1 else COAL)
    wave = noise(5)
    for y in range(30, N):
        for x in range(N):
            if y > 36 + 3 * wave(x, 5, 7) or 17 - (y - 30) < x < 41 + (y - 30) // 2:
                dot(image, x, y, COAL if wave(x, y, 5) > 0.2 else BLOOD)
    return image


def pillars():
    image = cloud(83, [ICE, MIST, SKY, BLUE, NAVY], lambda dx, dy: 0.9 - 0.2 * dy, 11, 16)()
    wave = noise(6)
    for cx, top, half in ((12, 6, 4.5), (25, 15, 3.6), (36, 23, 3.4)):
        for y in range(top, N):
            for x in range(N):
                mid = cx + 1.6 * wave(3 + cx, y, 7) + (y - top) * 0.08
                wide = half * min(1, 0.55 + (y - top) / 12) + 0.8 * wave(x, y, 3)
                if abs(x - mid) < wide:
                    dot(image, x, y, BLUSH if y < top + 2 else RED if x < mid - wide * 0.35 else CLAY if x < mid + wide * 0.4 else BLOOD)
        spark(image, cx + 1, top - 1, WHITE, 2)
    return image


def eta():
    image = cloud(84, [BLUSH, ROSE, RED, RUST, CLAY], lambda dx, dy: 0.75 - 0.45 * math.hypot(dx, dy) - (0.8 if abs(dx * 0.7 + dy * 0.7 - 0.1) < 0.09 else 0), 9, 22)()
    for x, y, r in ((17, 21, 5.5), (26, 14, 5.5)):
        for v in range(N):
            for u in range(N):
                if math.hypot(u - x, v - y) < r:
                    dot(image, u, v, WHITE if math.hypot(u - x + 1.5, v - y + 1.5) < r * 0.5 else ICE if (u + v) % 3 else MIST)
    spark(image, 22, 18, WHITE, 5)
    return image


def catseye():
    image = new()
    for r in (22, 19, 16):
        ring(image, MID, MID, r, r, 0, NAVY if r == 22 else BLUE, True, 1)
        ring(image, MID, MID, r, r, 0, NAVY if r == 22 else BLUE, False, 1)
    for turn, color in ((-0.7, SKY), (0.7, MIST)):
        for k in (True, False):
            ring(image, MID, MID, 13, 6.5, math.degrees(turn), color, k, 2.4)
    for k in (True, False):
        ring(image, MID, MID, 8, 8, 0, RED, k, 1.6)
    spark(image, 24, 24, WHITE, 3)
    for a in (0, -1):
        for b in (0, -1):
            dot(image, 24 + a, 24 + b, WHITE)
    field(image, 3, 8)
    return image


def dumbbell():
    def shape(dx, dy):
        c, s = math.cos(0.5), math.sin(0.5)
        u, v = dx * c + dy * s, -dx * s + dy * c
        return 1.15 - math.hypot(u, v) / 0.68 - (0.9 if abs(u) > 0.2 + 0.75 * abs(v) + 0.1 else 0)
    return cloud(85, [ICE, MIST, SKY, AZURE, BLUE, RUST], shape, 9, 14, over=lambda i: spark(i, 24, 24, WHITE, 2))()


def hole(seed, colors, r=9, turn=0.3, jet=False):
    """A black hole with the glowing gas around it."""
    def draw():
        image = new()
        wave = noise(seed)
        if jet:
            for far in range(10, 32):
                for off in range(-(far // 12), far // 12 + 1):
                    if (far + off) % 2 == 0 or far < 18:
                        dot(image, 24 + far * 0.75 - off, 23 - far * 0.7 - off, ICE if far < 16 else SKY if far < 24 else BLUE)
        for y in range(N):
            for x in range(N):
                dx, dy = x - MID, y - MID
                d = math.hypot(dx, dy)
                heavy = 1 + 0.55 * math.sin(math.atan2(dy, dx) - turn) + 0.25 * wave(x, y, 6)
                if r <= d < r + 6.5 * heavy:
                    part = (d - r) / (6.5 * heavy)
                    dot(image, x, y, colors[min(len(colors) - 1, int(part * len(colors)))])
                elif d < r:
                    dot(image, x, y, (0, 0, 0))
        field(image, seed, 10)
        return image
    return draw


def companion(image):
    for y in range(N):
        for x in range(N):
            d = math.hypot(x - 38, y - 8)
            if d < 5.5:
                dot(image, x, y, WHITE if d < 2 else BLUSH if d < 3.6 else ROSE if (x + y) % 2 == 0 else MIST)


def cartwheel():
    image = new()
    for w, h, color, thick in ((21, 14, SKY, 3.6), (20, 13.3, ICE, 1.7), (7.5, 5, ROSE, 2)):
        for front in (True, False):
            ring(image, 23, 26, w, h, -20, color, front, thick)
    for n in range(9):
        turn = math.tau * n / 9
        for t in range(8, 18):
            if t % 2 == 0:
                u, v = t * math.cos(turn), t * 0.66 * math.sin(turn)
                c, s = math.cos(math.radians(-20)), math.sin(math.radians(-20))
                dot(image, round(23 + u * c - v * s), round(26 + u * s + v * c), BLUE)
    for y in range(N):
        for x in range(N):
            if math.hypot(x - 23, (y - 26) * 1.4) < 3.4:
                dot(image, x, y, WHITE)
            if math.hypot(x - 42, y - 8) < 2.6 or math.hypot((x - 34) * 1.5, y - 4) < 2.4:
                dot(image, x, y, MIST)
    field(image, 4, 9)
    return image


def cigar():
    image = new()
    rnd = random.Random(6)
    for _ in range(420):
        side = rnd.choice((-1, 1))
        far = rnd.uniform(3, 20)
        x, y = rnd.gauss(0, 2.5 + far * 0.26), side * far
        dot(image, round(MID + x * 0.86 + y * 0.4), round(MID - x * 0.4 + y * 0.86), RED if far < 9 else RUST if far < 14 else CLAY)
    top = edge_on(6, 22, 0.2, 4, -0.45, dust=NAVY, colors=(WHITE, WHITE, ICE, MIST))()
    image.paste(top, (0, 0), top)
    return image


def centaurus():
    image = glow(7, [WHITE, WHITE, BLUSH, PALE, GRAY, SLATE], 21)()
    wave = noise(7)
    for x in range(N):
        for y in range(N):
            v = (y - MID) + (x - MID) * 0.45 + 2.2 * wave(x, y, 7)
            if abs(v) < 4 and math.hypot(x - MID, y - MID) < 20:
                dot(image, x, y, COAL if abs(v) < 2.4 else CLAY if (x + y) % 2 else RUST)
    for far in range(8, 32):
        if far % 2 or far < 16:
            dot(image, round(24 - far * 0.45), round(23 - far * 0.85), SKY)
            dot(image, round(25 - far * 0.45), round(23 - far * 0.85), BLUE)
    return image


def flare(draw, *points):
    def out():
        image = draw()
        for x, y, long in points:
            spark(image, x, y, WHITE, long)
        return image
    return out


def mira():
    """A star with a tail, as it flies through the gas between the stars."""
    image = comet(25, 1, 28, 40, 8, tail=(BLUSH, ROSE, RUST, CLAY), at=(14, 16), core=False)()
    return star(25, COOL, 8.5, 13, at=(14, 16), image=image)()


def titan_haze(image):
    for front in (True, False):
        ring(image, MID, MID, 21.5, 21.5, 0, SKY, front, 1)


def miranda_cliff(image):
    for k, x in enumerate(range(12, 36)):
        y = 17 + abs(x - 24) * 0.9
        for i in range(5):
            if math.hypot(x - MID, y + i - MID) < 18:
                dot(image, x, round(y) + i, WHITE if i < 2 else SLATE)
    for i in range(4):
        for x in range(8, 24):
            if math.hypot(x - MID, 33 + i * 2 - x * 0.2 - MID) < 18:
                dot(image, x, round(33 + i * 2 - x * 0.2), STONE)


def geysers(image):
    for x, y in ((17, 30), (23, 33), (29, 30), (20, 26)):
        for i in range(9):
            dot(image, x + i, y - i // 3, SLATE if i < 6 else STONE)
        dot(image, x, y, COAL)


DRAW = {
    # Close to home
    "tranquility": tranquility, "olympus": olympus, "valles": valles, "jezero": jezero, "gale": gale, "aitken": aitken,
    "caloris": caloris, "maxwell": maxwell,
    "phobos": lump(3, GRAYS, r=19, wide=1.2, turn=0.3, holes=4, over=lambda i: crater(i, 15, 22, 5.5, PALE, COAL)),
    "deimos": lump(11, [BLUSH, PALE, GRAY, STONE, SLATE, COAL], r=14, wide=1.2, turn=-0.4, holes=2),
    "mercury": world(51, GRAYS, holes=scars(13, 2, big=0.15)),
    "venus": world(52, [WHITE, BLUSH, BLUSH, ROSE, RED, RUST, CLAY], rough=0.12, skin=bands([BLUSH, WHITE, ROSE, RED, RUST, CLAY, BLOOD], 2.4, 0.4, 0.5)),
    "tycho": world(53, [WHITE, PALE, GRAY, GRAY, STONE, SLATE], skin=patches([STONE, STONE, SLATE, SLATE, COAL, COAL], 9, 0.25, lambda dx, dy: -dy * 0.7), over=lambda i: crater(i, 23, 34, 3, WHITE, SLATE, 13, 2)),
    # Jupiter
    "europa": world(61, [WHITE, WHITE, ICE, ICE, MIST, SKY, BLUE], rough=0.08, over=cracks(RUST, 7, 11)),
    "io": io,
    "ganymede": world(62, BRIGHT[1:], skin=patches([STONE, STONE, SLATE, SLATE, COAL, COAL], 8, 0.02), holes=[(0.2, 0.45, 0.13), (-0.3, -0.5, 0.1), (0.55, -0.1, 0.09)]),
    "callisto": world(63, DARK, holes=scars(22, 6, big=0.12)),
    "amalthea": lump(13, REDS, r=19, wide=1.6, turn=-0.5, holes=3),
    "metis": lump(15, REDS, r=12, wide=1.4, turn=0.4, holes=1),
    "himalia": lump(16, GRAYS, r=17, wide=1.15, turn=0.8, holes=3),
    "thebe": lump(17, RUSTY, r=15, wide=1.1, holes=2, over=lambda i: crater(i, 27, 22, 5, ROSE, CLAY)),
    "adrastea": lump(18, REDS, r=9, wide=1.2),
    "pasiphae": lump(19, DARK, r=12, wide=1.2, turn=1, holes=2),
    "elara": lump(20, GRAYS, r=13, wide=1.1, turn=0.2, holes=3),
    "carme": and_moon(and_moon(and_moon(lump(22, RUSTY, r=12, holes=1), 41, 13, 2.4, RUSTY), 8, 38, 2, RUSTY, 5), 39, 38, 1.6, RUSTY, 6),
    "sinope": lump(23, DARK, r=10, wide=1.3, turn=-0.7, holes=1),
    # Asteroids
    "ceres": world(64, DARK[:1] + DARK, holes=scars(9, 11, big=0.12), over=lambda i: (crater(i, 26, 19, 4, GRAY, COAL), spark(i, 26, 19, WHITE, 1))),
    "vesta": lump(24, BRIGHT, r=20, wide=1.12, turn=0.1, holes=5),
    "bennu": lump(25, DARK, r=17, wide=1.05, turn=0.78, holes=1), "ryugu": lump(26, [STONE, SLATE, SLATE, COAL, (14, 14, 18)], r=16, turn=0.78, holes=2),
    "ida": ida, "dimorphos": dimorphos, "eros": eros, "itokawa": itokawa,
    "psyche": lump(27, [WHITE, ICE, PALE, GRAY, STONE, SLATE], r=19, wide=1.25, turn=0.6, holes=4),
    "pallas": world(65, GRAYS, r=19, holes=scars(16, 12, big=0.17)),
    "apophis": lump(28, [BLUSH, ROSE, GRAY, STONE, SLATE, COAL], r=15, wide=1.6, turn=-0.8, holes=1),
    "hygiea": world(66, DARK, r=19, holes=scars(6, 14, big=0.1)),
    "juno": lump(29, [BLUSH, PALE, GRAY, STONE, SLATE, COAL], r=18, wide=1.2, turn=1.2, holes=4),
    # Nearby stars
    "proxima": star(1, DWARF, 7, 15), "sirius": pair((2, HOT, 10, 18, (22, 25)), (3, HOT, 1.6, 3, (41, 10))), "barnard": star(3, DWARF, 8, 14),
    "tauceti": star(4, SUNNY, 11, 18), "procyon": pair((5, WHITISH, 10, 17, (20, 26)), (6, HOT, 1.6, 3, (40, 12)), path=(23, 11, -30)),
    "cygni61": pair((7, COOL, 8, 13, (15, 30)), (8, DWARF, 7, 12, (34, 16))), "wolf359": star(9, (RED, RUST, CLAY, WINE), 6, 12),
    "epseridani": with_dust(star(10, (WHITE, BLUSH, ROSE, RED), 8, 13), 22, 7, -18, GRAY), "vanmaanen": star(11, HOT, 3.4, 12, 4),
    "epsindi": pair((12, COOL, 10, 16, (18, 28)), (13, (RUST, CLAY, WINE, BLOOD), 2.6, 3, (38, 10)), (14, (RUST, CLAY, WINE, BLOOD), 2, 3, (43, 14))),
    "lalande": star(15, DWARF, 9, 17), "ross128": star(16, (ROSE, EMBER, RUST, CLAY), 7, 11), "kapteyn": star(17, (ROSE, RED, CLAY, RUST), 8, 18, 6),
    # Saturn
    "titan": world(67, [BLUSH, ROSE, ROSE, RED, RUST, CLAY], r=19, rough=0.07, skin=patches([RUST, RUST, CLAY, CLAY, BLOOD, BLOOD], 8, 0.32), over=titan_haze),
    "enceladus": enceladus, "mimas": world(68, BRIGHT, holes=[(0.28, -0.12, 0.34)] + scars(5, 21, big=0.09), over=lambda i: spark(i, 29, 21, WHITE, 1)),
    "iapetus": iapetus, "hyperion": hyperion, "pan": pan, "tethys": tethys, "janus": janus, "dione": dione,
    "phoebe": lump(30, DARK, r=20, wide=1.05, holes=7), "daphnis": waves(3.6, 7), "rhea": world(69, BRIGHT, holes=scars(15, 23, big=0.14)), "prometheus": fring,
    # Comets
    "halley": comet(1, 6, -38, 42, 9, 2), "chury": chury, "halebopp": comet(3, 6, -62, 40, 7, 2, tail=(WHITE, ICE, AZURE, BLUE), at=(11, 40)),
    "swift": shower(4, ICY), "levy": pieces, "wild": lump(33, GRAYS, r=17, wide=1.15, holes=8), "neowise": comet(7, 4, -75, 44, 13, 1, tail=(WHITE, BLUSH, ROSE, RUST), at=(14, 43), bent=0.25),
    "encke": comet(8, 5, -20, 26, 8, tones=DARK, tail=(MIST, SKY, BLUE, NAVY), at=(12, 30)), "tempel": tempel, "hyakutake": comet(10, 3.4, -45, 58, 3.4, tail=(WHITE, ICE, MIST, SKY), at=(5, 43)),
    "hartley": hartley, "leonids": shower(12, GRAYS), "borrelly": lump(34, [STONE, SLATE, COAL, COAL, (14, 14, 18)], r=18, wide=2, turn=-0.6, over=lambda i: cone(i, 26, 19, -1.2, 9, 15)),
    # Planets of other stars
    "pegasi51": before(small(world(91, REDS, r=13, skin=bands([BLUSH, ROSE, RED, RUST, CLAY], 3)), 30, 30), SUNNY, 13, (8, 8)),
    "proximab": before(small(world(92, RUSTY, r=13, skin=patches([SKY, BLUE, BLUE, NAVY, DEEP, NIGHT], 7, 0.05)), 29, 30), DWARF, 9, (10, 10)),
    "trappist": seven, "kepler16": suns2,
    "cancri55": before(small(world(93, [SLATE, COAL, COAL, BLOOD, CLAY, RUST], r=12, rim=RED, over=cracks(RED, 3, 7, 12)), 31, 31), SUNNY, 20, (6, 6), glow_to=1.25),
    "hd189733": world(94, BLUES, skin=bands([WHITE, MIST, SKY, AZURE, BLUE, NAVY], 2.6, 0.3, 0.2)), "wasp12": wasp, "poltergeist": pulsar,
    "kepler186": before(small(world(95, ICY[1:], r=14, skin=patches([RED, RUST, RUST, CLAY, WINE, BLOOD], 8, 0.12)), 29, 29), DWARF, 6, (8, 8)),
    "osiris": transit, "gj1214": world(96, [WHITE, ICE, ICE, MIST, MIST, SKY, BLUE], r=18, rough=0.06),
    "pictoris": with_dust(small(world(97, RUSTY, r=10, skin=bands([ROSE, BLUSH, ROSE, RED, CLAY, BLOOD], 3)), MID, MID), 23, 5, -35, STONE),
    "k218": before(small(world(98, BLUES, r=15, rough=0.1, skin=bands([ICE, MIST, SKY, BLUE, NAVY, NIGHT], 2)), 29, 29), DWARF, 6, (8, 9)),
    # Uranus and Neptune
    "triton": world(101, [WHITE, BLUSH, PALE, PALE, GRAY, STONE], skin=patches([ICE, MIST, MIST, SKY, SKY, BLUE], 7, 0.1, lambda dx, dy: -dy), over=geysers),
    "miranda": world(102, GRAYS, r=19, holes=scars(7, 31, big=0.1), over=miranda_cliff), "titania": world(103, GRAYS, holes=scars(9, 32), over=cracks(PALE, 11, 3)),
    "nereid": lump(35, GRAYS, r=13, holes=3), "ariel": world(104, BRIGHT, r=19, holes=scars(5, 33, big=0.1), over=cracks(STONE, 12, 6, 19)),
    "puck": world(105, DARK, r=12, holes=[(0.2, -0.2, 0.3), (-0.45, 0.3, 0.2)]), "proteus": lump(36, DARK, r=19, holes=7, over=lambda i: crater(i, 21, 27, 7, STONE, COAL)),
    "umbriel": world(106, DARK, r=19, holes=scars(12, 34), over=lambda i: crater(i, 27, 11, 3.4, WHITE, SLATE)), "larissa": lump(37, DARK, r=13, wide=1.2, turn=0.5, holes=3),
    "oberon": world(107, [BLUSH, GRAY, GRAY, STONE, SLATE, COAL], holes=scars(12, 35), over=lambda i: crater(i, 20, 26, 4.4, PALE, COAL, 9, 3)),
    "hippocamp": and_moon(lump(38, DARK, r=6), 38, 34, 1.4, DARK), "cordelia": waves(3, 9), "galatea": ringed(lump(39, DARK, r=11, wide=1.2, holes=2), 22.5, 8, 24, BLUE, NAVY),
    # Bright stars
    "polaris": star(21, WHITISH, 8, 18, 4), "betelgeuse": star(22, (ROSE, RED, EMBER, RUST), 19, 23), "vega": star(23, HOT, 10, 18, 8), "rigel": star(24, (WHITE, MIST, SKY, AZURE), 14, 22, 4),
    "mira": mira, "altair": squeezed(star(26, WHITISH, 13, 19), 0.72), "antares": pair((27, (ROSE, EMBER, RUST, CLAY), 17, 21, (21, 26)), (28, HOT, 2.4, 4, (43, 8))),
    "arcturus": star(29, (BLUSH, ROSE, RED, RUST), 15, 21), "capella": pair((30, SUNNY, 9, 13, (16, 18)), (31, SUNNY, 7.5, 11, (32, 25)), (32, DWARF, 2, 3, (12, 41)), (33, DWARF, 1.6, 3, (18, 43))),
    "canopus": star(34, WHITISH, 12, 20, 6), "spica": pair((35, HOT, 10, 14, (17, 26)), (36, HOT, 6.5, 10, (34, 21))), "aldebaran": star(37, (BLUSH, RED, EMBER, RUST), 14, 21, 4), "deneb": star(38, (WHITE, ICE, SKY, BLUE), 13, 23, 8),
    # Beyond Neptune
    "charon": world(111, GRAYS, r=17, skin=patches([RED, RUST, RUST, CLAY, WINE, BLOOD], 6, 0.5, lambda dx, dy: -dy * 1.1 - 0.35), holes=scars(6, 41, big=0.12), over=lambda i: [dot(i, x, round(25 + 2 * math.sin(x / 3)), COAL) for x in range(10, 38)]),
    "arrokoth": arrokoth, "eris": and_moon(world(112, BRIGHT, r=18, rough=0.08), 43, 8, 2.2, GRAYS), "haumea": egg(113, BRIGHT, 1.75, -0.4, ringed=(23, 6, 22)), "sedna": world(114, REDS, r=16, rough=0.12, holes=scars(3, 42, big=0.1)),
    "chariklo": ringed(lump(40, DARK, r=12, wide=1.1, holes=2), 19, 6, -20, PALE, GRAY, 3.5), "makemake": and_moon(world(115, RUSTY, r=18, rough=0.1), 42, 39, 2, DARK), "nix": lump(41, BRIGHT, r=15, wide=1.4, turn=0.7, holes=2, over=lambda i: crater(i, 25, 23, 4, ROSE, RUST)),
    "quaoar": ringed(world(116, REDS, r=12, holes=scars(3, 43, 12)), 22.5, 7, 16), "chiron": comet(45, 9, -30, 30, 11, tones=GRAYS, tail=(MIST, SKY, BLUE, NAVY), at=(15, 31)), "orcus": and_moon(world(117, GRAYS, r=17), 42, 12, 5, DARK),
    "gonggong": and_moon(world(118, [RED, RUST, RUST, CLAY, WINE, BLOOD], r=18, holes=scars(4, 44, big=0.1)), 41, 40, 1.8, DARK), "hydra": lump(42, BRIGHT, r=16, wide=1.5, turn=-0.9, holes=4),
    # Nebulae and clusters
    "orion": cloud(121, [WHITE, BLUSH, ROSE, RED, RUST, NAVY], blob(0.95, 1.15, 0.0, 0.1), 10, 18, over=lambda i: [spark(i, x, y, WHITE, 1) for x, y in ((23, 25), (26, 27), (24, 29), (28, 24))]),
    "pleiades": pleiades, "crab": cloud(122, [WHITE, MIST, SKY, RED, RUST, CLAY], blob(0.85, 1.05, 0, 0, 0.75), 4.5, 12), "ringnebula": cloud(123, [WHITE, ROSE, RED, SKY, BLUE], shell(0.32, 0.85, 0.75, 0.5), 9, 12, over=lambda i: spark(i, 24, 24, WHITE, 1)),
    "horsehead": horsehead, "eagle": pillars, "omega": swarm(124, 900, 22, (WHITE, WHITE, ICE, BLUSH, ROSE, MIST), 0.95), "helix": cloud(125, [BLUSH, ROSE, RED, EMBER, SKY], shell(0.38, 1.0, 0.9, 0.2, 1.2), 7, 12, over=lambda i: spark(i, 24, 24, WHITE, 2)),
    "carina": eta, "hyades": flare(swarm(126, 60, 21, (WHITE, ICE, BLUSH, SKY), 0.8, 7), (12, 34, 3)), "catseye": catseye, "dumbbell": dumbbell,
    "lagoon": cloud(127, [WHITE, BLUSH, ROSE, RED, RUST, CLAY], lambda dx, dy: 1.0 - math.hypot(dx * 0.85, dy * 1.25) / 0.85 - (0.8 if abs(dy - 0.5 * dx - 0.05) < 0.07 else 0), 8, 24),
    # Galaxies
    "andromeda": flare(spiral(131, 2, 3.4, 0.34, -0.6, 25, 0.2), (33, 34, 1)), "sagittarius": hole(132, (WHITE, ROSE, RED, EMBER, RUST, CLAY), 8), "whirlpool": spiral(133, 2, 3.0, 0.92, 0.6, 20, 0.16, over=companion),
    "magellan": cloud(134, [WHITE, ICE, MIST, SKY, BLUE, NAVY], lambda dx, dy: 1.0 - math.hypot(dx * 0.8 + dy * 0.5, dy * 1.5 - dx * 0.4) / 0.75, 6, 40, over=lambda i: [dot(i, 33 + a, 14 + b, RED) for a in range(3) for b in range(3)]),
    "sombrero": edge_on(135, 23, 0.22, 10, -0.1), "m87": hole(136, (WHITE, BLUSH, ROSE, EMBER, RUST, CLAY), 7, 1.2, True), "cartwheel": cartwheel,
    "triangulum": spiral(137, 3, 2.2, 0.62, 0.9, 23, 0.09, core=(WHITE, ICE), loose=0.42), "cigar": cigar, "centaurus": centaurus,
    "smallcloud": cloud(138, [WHITE, ICE, MIST, SKY, NAVY], lambda dx, dy: 0.95 - math.hypot(dx * 1.4 - dy * 0.6, dy * 0.9 + dx * 0.4) / 0.72, 5, 36), "pinwheel": spiral(139, 4, 2.4, 0.97, 0.2, 23, 0.1, core=(WHITE, ICE)), "bode": spiral(140, 2, 3.6, 0.66, 0.5, 22, 0.24),
}

if __name__ == "__main__":
    ACROSS = 13  # One row for each set
    names = list(DRAW)
    sheet = Image.new("RGBA", (ACROSS * N, math.ceil(len(names) / ACROSS) * N))
    for i, name in enumerate(names):
        sheet.paste(DRAW[name](), (i % ACROSS * N, i // ACROSS * N))
    pixels = list(zip(*[iter(sheet.tobytes())] * 4))
    colors = sorted(set(pixels), key=lambda c: (c[3], c))
    small_sheet = Image.new("P", sheet.size)
    small_sheet.putpalette([v for c in colors for v in c[:3]])
    small_sheet.putdata(list(map({c: i for i, c in enumerate(colors)}.get, pixels)))
    here = Path(__file__)
    small_sheet.save(here.with_name("finds.png"), optimize=True, transparency=bytes(c[3] for c in colors))
    here.with_name("finds.json").write_text(json.dumps(names) + "\n")
    print("finds", len(names), sheet.size, len(colors), "colors")
