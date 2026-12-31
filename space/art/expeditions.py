"""Draws the patches of the expeditions (../expeditions.mjs), 72 by 72 pixels each, into
expeditions.png: a column for each month, and a row for each edge.

    python space/art/expeditions.py        (needs Pillow)

They use the helpers and the colors of draw.py. The hexagon tells them from the round
patches for milestones.
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

from draw import AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE, ball, noise, rock

N = 72
MID = (N - 1) / 2
BLUSH, ROSE, CLAY = (253, 213, 211), (250, 140, 135), (135, 7, 0)
GOLD, AMBER, BRONZE = (255, 214, 102), (232, 164, 44), (150, 92, 14)
SPACE = (6, 9, 20)
EARTH = [WHITE, MIST, SKY, AZURE, BLUE, NAVY, DEEP]
MOON = [WHITE, PALE, PALE, GRAY, STONE, SLATE]
MARS = [BLUSH, ROSE, RED, EMBER, RUST, CLAY]


class Scene:
    """A picture of 72 by 72 pixels, of which the hexagon shows the middle."""

    def __init__(self, sky=SPACE, stars=0, seed=1):
        self.image = Image.new("RGBA", (N, N), (*sky, 255))
        self.pen = ImageDraw.Draw(self.image)
        rnd = random.Random(seed)
        for _ in range(stars):
            self.dot(rnd.randrange(10, 62), rnd.randrange(8, 64), rnd.choice([WHITE, MIST, SKY, STONE]))

    def dot(self, x, y, color):
        if 0 <= x < N and 0 <= y < N:
            self.image.putpixel((int(x), int(y)), (*color, 255))

    def poly(self, color, *points):
        self.pen.polygon(points, fill=(*color, 255))

    def box(self, color, x0, y0, x1, y1):
        self.pen.rectangle((x0, y0, x1, y1), fill=(*color, 255))

    def line(self, color, *points, wide=1):
        self.pen.line(points, fill=(*color, 255), width=wide)

    def oval(self, color, x0, y0, x1, y1):
        self.pen.ellipse((x0, y0, x1, y1), fill=(*color, 255))

    def ball(self, cx, cy, r, tones, rim=ICE, seed=3, **more):
        """A planet that can reach over the edge of the picture."""
        big = Image.new("RGBA", (N * 5, N * 5))
        ball(big, cx + 2 * N, cy + 2 * N, r, tones, rim, seed, **more)
        self.image.alpha_composite(big.crop((2 * N, 2 * N, 3 * N, 3 * N)))
        self.pen = ImageDraw.Draw(self.image)

    def ground(self, tones, top, seed, wavy=2.0):
        """Land from this height down, with stones on it."""
        wave = noise(seed)
        rnd = random.Random(seed)
        for x in range(N):
            edge = top + wavy * wave(x, 0, 12)
            for y in range(math.ceil(edge), N):
                far = (y - edge) / (N - top)
                tone = far * 0.8 + 0.22 * wave(x, y * 2.4, 7) + (0.12 if (x + y) % 2 and wave(x, y * 3, 5) > 0.3 else 0)
                self.dot(x, y, tones[min(len(tones) - 1, max(0, int(tone * len(tones))))])
        for _ in range(16):
            x, y = rnd.randrange(6, 66), rnd.randrange(top + 6, 68)
            wide = 1 + (y - top) // 11
            self.box(tones[0], x, y, x + wide, y)
            self.box(tones[-1], x, y + 1, x + wide, y + 1)

    def panel(self, cells, *corners, tones=(AZURE, BLUE, NAVY)):
        """A solar panel with four corners, and lines between its cells: across and down."""
        light, mid, dark = tones
        a, b, c, d = corners
        self.poly(mid, a, b, c, d)
        mix = lambda p, q, part: (p[0] + (q[0] - p[0]) * part, p[1] + (q[1] - p[1]) * part)
        for i in range(1, cells[0]):
            self.line(dark, mix(a, b, i / cells[0]), mix(d, c, i / cells[0]))
        for i in range(1, cells[1]):
            self.line(dark, mix(a, d, i / cells[1]), mix(b, c, i / cells[1]))
        self.line(light, d, a, b)
        self.line(dark, b, c, d)


def huygens():
    s = Scene(ROSE)
    for y in range(N):
        tone = [CLAY, RUST, EMBER, RED, ROSE, BLUSH][min(5, y // 9)]
        for x in range(N):
            s.dot(x, y, tone if (y % 9 > 1 or (x + y) % 2) else [CLAY, CLAY, RUST, EMBER, RED, ROSE][min(5, y // 9)])
    s.ground([ROSE, EMBER, RUST, RUST, CLAY, WINE], 50, 4)
    # The parachute, and its lines to the probe.
    s.poly(WHITE, (19, 21), (22, 14), (28, 10), (36, 8), (44, 10), (50, 14), (53, 21), (48, 19), (42, 22), (36, 19), (30, 22), (24, 19))
    s.poly(PALE, (44, 10), (50, 14), (53, 21), (48, 19), (43, 21))
    s.poly(RED, (28, 10), (36, 8), (36, 19), (30, 21))
    for x in (19, 30, 42, 53):
        s.line(PALE, (x, 21), (36, 38))
    # The probe: a flat drum with instruments on top.
    s.box(STONE, 33, 36, 39, 40)
    s.box(PALE, 34, 35, 36, 40)
    s.oval(GRAY, 23, 39, 49, 46)
    s.box(GRAY, 23, 42, 49, 47)
    s.oval(SLATE, 23, 44, 49, 52)
    s.oval(WHITE, 23, 38, 49, 45)
    s.oval(PALE, 26, 39, 47, 44)
    s.box(COAL, 26, 46, 29, 48)
    s.box(COAL, 42, 46, 45, 48)
    s.box(RED, 34, 47, 38, 49)
    s.oval(CLAY, 24, 54, 48, 57)
    return s.image


def perseverance():
    s = Scene(BLUSH)
    for y in range(26):
        for x in range(N):
            if y < 12 or (y < 18 and (x + y) % 2) or (x % 2 == 0 and y % 2 == 0):
                s.dot(x, y, ROSE)
    s.poly(RED, (0, 40), (10, 27), (18, 24), (27, 31), (36, 33), (50, 25), (60, 28), (72, 38), (72, 46), (0, 46))
    s.poly(EMBER, (18, 24), (27, 31), (36, 38), (24, 38))
    s.poly(EMBER, (50, 25), (60, 28), (72, 38), (56, 38))
    s.ground([RED, EMBER, RUST, RUST, CLAY], 40, 9)
    # The generator at the back, the body, and the arm in front.
    s.poly(SLATE, (13, 34), (20, 32), (22, 41), (15, 42))
    s.line(GRAY, (13, 34), (20, 32))
    s.box(WHITE, 20, 34, 48, 37)
    s.box(GRAY, 20, 38, 48, 43)
    s.box(PALE, 20, 38, 30, 42)
    s.box(STONE, 41, 38, 48, 43)
    s.box(RED, 32, 39, 34, 41)
    s.line(SLATE, (20, 44), (48, 44))
    # The mast with its camera.
    s.box(PALE, 41, 20, 42, 34)
    s.box(STONE, 43, 22, 43, 34)
    s.box(WHITE, 37, 14, 47, 20)
    s.box(GRAY, 37, 19, 47, 20)
    s.oval(COAL, 38, 15, 42, 19)
    s.dot(40, 16, AZURE)
    s.dot(45, 17, COAL)
    s.line(PALE, (48, 39), (55, 35), (59, 42), wide=2)
    s.box(STONE, 57, 42, 61, 45)
    for x in (17, 31, 46):
        s.line(PALE, (33, 44), (x + 3, 50))
        s.oval(COAL, x - 2, 46, x + 7, 55)
        s.oval(GRAY, x, 48, x + 5, 53)
        s.oval(SLATE, x + 2, 50, x + 3, 51)
    return s.image


def giotto():
    s = Scene(NIGHT, 26, 5)
    # The comet's tail points away from the light, which comes from the lower left.
    wave = noise(8)
    cx, cy = 37, 33
    for y in range(N):
        for x in range(N):
            along = (x - cx) * 0.78 - (y - cy) * 0.63
            across = abs((x - cx) * 0.63 + (y - cy) * 0.78)
            wide = 13 + 0.12 * along
            head = math.hypot(x - cx, y - cy)
            if along > 0 and across < wide or head < 14:
                fade = (across / wide if along > 0 else head / 14) + max(0, along) / 80 + 0.18 * wave(x, y, 5)
                color = WHITE if fade < 0.3 else ICE if fade < 0.48 else MIST if fade < 0.66 else SKY if fade < 0.86 else BLUE
                if fade < 0.8 or (x + y) % 2 == 0 and fade < 1.1:
                    s.dot(x, y, color)
    rock(s.image, 37, 33, 6.4, 3, [GRAY, STONE, SLATE, COAL, COAL])
    # The probe: a drum with a dish on one end.
    s.poly(GRAY, (17, 43), (29, 51), (22, 62), (10, 54))
    s.poly(PALE, (17, 43), (21, 46), (14, 57), (10, 54))
    s.poly(STONE, (26, 49), (29, 51), (22, 62), (19, 60))
    s.line(NAVY, (15, 47), (26, 54), wide=2)
    s.line(NAVY, (12, 51), (23, 58), wide=2)
    s.poly(WHITE, (14, 41), (32, 53), (29, 47), (22, 42))
    s.line(EMBER, (14, 41), (32, 53))
    s.line(PALE, (24, 46), (28, 40))
    s.box(RED, 28, 39, 29, 40)
    return s.image


def vostok():
    s = Scene(SPACE, 26, 11)
    s.ball(38, 104, 56, EARTH, seed=7, rough=0.3, size=12)
    # The engine part, the ring of tanks, and the ball with the pilot.
    s.poly(STONE, (42, 32), (56, 40), (56, 48), (42, 47))
    s.poly(PALE, (42, 32), (56, 40), (56, 42), (42, 37))
    s.poly(SLATE, (42, 44), (56, 46), (56, 48), (42, 47))
    s.box(COAL, 57, 41, 60, 47)
    s.box(EMBER, 61, 42, 62, 46)
    for y in (31, 36, 41, 46):
        s.oval(GRAY, 38, y - 2, 43, y + 3)
        s.oval(WHITE, 39, y - 2, 41, y)
    s.ball(28, 38, 13, [WHITE, WHITE, PALE, PALE, GRAY, STONE, SLATE], PALE, seed=2, rough=0.06)
    s.oval(SLATE, 20, 32, 28, 40)
    s.oval(NAVY, 21, 33, 27, 39)
    s.line(SKY, (22, 35), (24, 33))
    for y in range(27, 50):
        s.box(RED, 31 + (y - 26) // 6, y, 32 + (y - 26) // 6, y)
    s.line(PALE, (17, 30), (11, 20))
    s.line(PALE, (20, 28), (18, 17))
    s.line(PALE, (50, 36), (60, 26))
    return s.image


def skylab():
    s = Scene(SPACE, 22, 4)
    s.ball(20, 88, 46, EARTH, seed=12, rough=0.3, size=11)
    # The four wings of the telescope, like a windmill.
    blue = (SKY, BLUE, NAVY)
    s.panel((4, 2), (13, 15), (28, 24), (25, 29), (10, 20), tones=blue)
    s.panel((4, 2), (34, 33), (49, 42), (46, 47), (31, 38), tones=blue)
    s.panel((2, 4), (39, 9), (44, 12), (36, 27), (31, 24), tones=blue)
    s.panel((2, 4), (28, 31), (33, 34), (24, 49), (19, 46), tones=blue)
    s.poly(WHITE, (27, 23), (35, 27), (32, 35), (24, 31))
    s.poly(GRAY, (32, 26), (35, 27), (32, 35), (29, 33))
    s.oval(COAL, 26, 26, 30, 30)
    # The workshop behind it, with its one wing.
    s.poly(PALE, (35, 24), (43, 16), (57, 30), (48, 40))
    s.poly(WHITE, (39, 20), (43, 16), (57, 30), (54, 33))
    s.poly(STONE, (35, 24), (38, 21), (52, 36), (48, 40))
    s.line(EMBER, (46, 20), (39, 28))
    s.line(COAL, (52, 25), (44, 35))
    s.panel((5, 2), (51, 36), (62, 50), (57, 54), (46, 40), tones=blue)
    s.poly(GOLD, (44, 17), (56, 29), (55, 31), (42, 18))
    return s.image


def hayabusa():
    s = Scene(SPACE, 26, 21)
    # The asteroid, in two parts.
    tones = [PALE, GRAY, STONE, STONE, SLATE, COAL]
    rock(s.image, 27, 56, 17, 4, tones)
    rock(s.image, 50, 52, 12, 9, tones)
    for x, y in ((20, 52), (31, 60), (36, 51), (50, 48), (55, 55), (26, 47)):
        s.box(SLATE, x, y, x + 2, y + 1)
        s.box(PALE, x, y + 2, x + 2, y + 2)
    # The probe comes down with its horn.
    s.panel((4, 3), (8, 16), (25, 20), (23, 31), (6, 27))
    s.panel((4, 3), (46, 25), (63, 29), (61, 40), (44, 36))
    s.line(PALE, (25, 25), (45, 30), wide=1)
    s.poly(AMBER, (29, 18), (43, 21), (41, 36), (27, 33))
    s.poly(GOLD, (29, 18), (36, 20), (34, 34), (27, 33))
    s.poly(BRONZE, (28, 30), (41, 33), (41, 36), (27, 33))
    s.oval(WHITE, 28, 11, 45, 20)
    s.oval(PALE, 31, 13, 43, 19)
    s.line(STONE, (36, 10), (37, 15))
    s.poly(GRAY, (32, 35), (36, 36), (37, 42), (30, 41))
    s.box(RED, 38, 24, 40, 27)
    s.dot(33, 44, ICE)
    s.dot(30, 45, ICE)
    s.dot(37, 45, ICE)
    return s.image


def apollo():
    s = Scene(SPACE, 24, 31)
    s.ball(52, 20, 7, EARTH, seed=5, rough=0.4, size=5)
    s.ground([PALE, GRAY, GRAY, STONE, STONE, SLATE], 48, 14, wavy=1.4)
    # The legs, the golden lower part, and the cabin.
    for x0, x1, x2 in ((27, 20, 17), (43, 50, 53)):
        s.line(GRAY, (x0, 38), (x2, 53), wide=2)
        s.line(STONE, (x0, 45), (x1, 48))
        s.box(PALE, x2 - 3, 53, x2 + 3, 54)
    s.line(STONE, (35, 46), (35, 55), wide=2)
    s.box(PALE, 32, 55, 38, 56)
    s.poly(AMBER, (24, 37), (46, 37), (46, 46), (24, 46))
    s.poly(GOLD, (24, 37), (32, 37), (32, 46), (24, 46))
    s.poly(BRONZE, (41, 37), (46, 37), (46, 46), (41, 46))
    s.poly(STONE, (31, 47), (39, 47), (42, 51), (28, 51))
    s.poly(PALE, (28, 20), (41, 20), (46, 26), (46, 33), (42, 36), (28, 36), (24, 32), (24, 25))
    s.poly(WHITE, (28, 20), (34, 20), (32, 36), (28, 36), (24, 32), (24, 25))
    s.poly(STONE, (42, 21), (46, 26), (46, 33), (42, 36))
    s.poly(NAVY, (27, 24), (31, 24), (30, 28))
    s.poly(NAVY, (35, 24), (39, 24), (36, 28))
    s.box(SLATE, 31, 30, 37, 36)
    s.box(COAL, 32, 31, 36, 36)
    s.line(PALE, (43, 20), (47, 15))
    s.oval(PALE, 27, 14, 32, 19)
    # The flag.
    s.line(PALE, (53, 31), (53, 49))
    s.box(WHITE, 54, 31, 61, 37)
    for y in (31, 33, 35, 37):
        s.box(EMBER, 54, y, 61, y)
    s.box(BLUE, 54, 31, 57, 34)
    return s.image


def voyager():
    s = Scene(SPACE, 28, 41)
    s.ball(56, 60, 19, [ICE, MIST, SKY, SKY, AZURE, BLUE, NAVY, DEEP], seed=6, rough=0.16, size=9)
    # The long arm, the generators, and the instruments.
    s.line(GRAY, (34, 38), (12, 58))
    s.line(STONE, (36, 38), (13, 59))
    s.line(GRAY, (38, 36), (60, 26), wide=2)
    s.box(STONE, 55, 24, 61, 30)
    s.box(COAL, 56, 27, 58, 30)
    s.line(GRAY, (28, 32), (14, 36), wide=2)
    s.poly(SLATE, (8, 35), (15, 33), (16, 38), (9, 40))
    s.line(RED, (9, 37), (15, 35))
    s.poly(STONE, (28, 34), (43, 34), (41, 43), (30, 43))
    s.poly(GOLD, (31, 36), (36, 36), (36, 41), (31, 41))
    s.oval(BRONZE, 32, 37, 35, 40)
    # The dish looks back at Earth.
    s.oval(GRAY, 18, 14, 52, 38)
    s.oval(WHITE, 18, 12, 52, 35)
    s.oval(PALE, 22, 15, 50, 34)
    s.oval(WHITE, 24, 15, 46, 30)
    s.line(STONE, (24, 21), (35, 9))
    s.line(STONE, (47, 21), (35, 9))
    s.line(STONE, (35, 32), (35, 9))
    s.box(SLATE, 32, 8, 38, 11)
    s.box(RED, 33, 8, 37, 8)
    return s.image


def dart():
    s = Scene(SPACE, 26, 51)
    rock(s.image, 53, 41, 17, 6, [PALE, GRAY, GRAY, STONE, SLATE, COAL])
    for x, y in ((56, 34), (60, 46), (50, 52)):
        s.box(SLATE, x, y, x + 2, y + 1)
        s.box(PALE, x, y + 2, x + 2, y + 2)
    # The flash, and what flies off.
    for turn in range(16):
        a = math.tau * turn / 16 + 0.1
        long = 13 if turn % 2 else 8
        for step in range(3, long):
            x, y = 40 + step * math.cos(a), 37 + step * math.sin(a)
            s.dot(x, y, WHITE if step < 5 else GOLD if step < 9 else RED)
    s.oval(GOLD, 36, 33, 44, 41)
    s.oval(WHITE, 38, 35, 42, 39)
    # The probe on its way, with two long wings.
    s.panel((2, 6), (18, 8), (24, 10), (22, 29), (16, 27))
    s.panel((2, 6), (14, 36), (20, 38), (17, 58), (11, 56))
    s.poly(PALE, (12, 28), (24, 31), (22, 40), (10, 37))
    s.poly(WHITE, (12, 28), (24, 31), (23, 34), (11, 31))
    s.poly(AMBER, (20, 30), (24, 31), (22, 40), (18, 39))
    s.box(COAL, 24, 33, 26, 37)
    s.line(SKY, (28, 35), (32, 36))
    return s.image


def sputnik():
    s = Scene(NIGHT, 30, 61)
    s.ball(64, 82, 36, EARTH, seed=9, rough=0.3, size=10)
    # Four antennas that sweep back, and the polished ball.
    for x, y, tone in ((62, 13, PALE), (60, 27, GRAY), (46, 7, PALE), (63, 36, STONE)):
        s.line(tone, (32, 38), (x, y))
    s.ball(28, 41, 15, [WHITE, WHITE, PALE, PALE, GRAY, STONE, SLATE, COAL], SKY, seed=4, rough=0.04)
    s.oval(WHITE, 19, 31, 25, 36)
    for step in range(60):
        a = math.radians(-60 + step * 3)
        x, y = 28 + 14 * math.cos(a) * 0.35 + 3, 41 + 14 * math.sin(a)
        s.dot(x, y, SLATE)
    for x, y in ((37, 29), (41, 36), (31, 27), (42, 43)):
        s.box(RED, x, y, x + 1, y + 1)
    # Its beep.
    for r in (6, 10):
        for step in range(-9, 10):
            a = math.radians(200 + step * 4)
            s.dot(14 + r * math.cos(a), 24 + r * math.sin(a), RED)
    return s.image


def zarya():
    s = Scene(SPACE, 24, 71)
    s.ball(30, 100, 52, EARTH, seed=15, rough=0.3, size=12)
    s.panel((5, 3), (6, 24), (26, 14), (30, 22), (10, 32))
    s.panel((5, 3), (41, 41), (61, 31), (65, 39), (45, 49))
    s.line(PALE, (28, 19), (43, 44), wide=2)
    # The long body, from one port to the other.
    s.poly(PALE, (15, 40), (43, 17), (51, 27), (23, 50))
    s.poly(WHITE, (15, 40), (43, 17), (46, 20), (18, 43))
    s.poly(GRAY, (20, 46), (48, 23), (51, 27), (23, 50))
    s.poly(STONE, (22, 48), (50, 25), (51, 27), (23, 50))
    s.line(SLATE, (22, 34), (30, 44))
    s.line(SLATE, (31, 27), (39, 37))
    s.line(EMBER, (34, 25), (41, 34))
    s.poly(SLATE, (43, 17), (47, 13), (54, 22), (51, 27))
    s.poly(GRAY, (47, 13), (50, 13), (56, 20), (54, 22))
    s.poly(STONE, (12, 42), (15, 40), (23, 50), (20, 52))
    s.poly(COAL, (12, 42), (10, 45), (17, 53), (20, 52))
    s.box(RED, 25, 39, 27, 41)
    s.box(BLUE, 28, 36, 30, 38)
    return s.image


def webb():
    s = Scene(NIGHT, 34, 81)
    # The shield keeps the sun away.
    s.poly(STONE, (7, 52), (30, 45), (66, 50), (40, 62))
    s.poly(PALE, (7, 50), (30, 43), (66, 48), (40, 59))
    s.poly(BLUSH, (12, 50), (30, 45), (60, 48), (40, 56))
    s.poly(ROSE, (40, 56), (60, 48), (48, 47), (32, 52))
    s.poly(GRAY, (31, 38), (40, 38), (43, 49), (29, 49))
    # Eighteen mirrors.
    wide, high = 7, 6
    for row in range(-2, 3):
        for col in range(5 - abs(row)):
            if row == 0 and col == 2:
                continue
            x = 35.5 + (col - (4 - abs(row)) / 2) * (wide + 1)
            y = 25 + row * (high + 1)
            tone = [GOLD, GOLD, AMBER][(col + row) % 3] if row < 2 else AMBER
            s.poly(tone, (x - 3, y - 2), (x, y - 4), (x + 3, y - 2), (x + 3, y + 2), (x, y + 4), (x - 3, y + 2))
            s.line(BRONZE, (x + 3, y - 1), (x + 3, y + 2), (x, y + 4))
            s.dot(x - 1, y - 2, WHITE)
    s.oval(COAL, 33, 22, 38, 28)
    # The small mirror in front, on its three arms.
    for x, y in ((18, 40), (53, 40), (35, 7)):
        s.line(GRAY, (35, 25), (x, y))
    s.box(PALE, 34, 24, 37, 26)
    return s.image


SCENES = [
    (huygens, CLAY), (perseverance, RUST), (giotto, NAVY), (vostok, EMBER), (skylab, BLUE), (hayabusa, STONE),
    (apollo, BLUE), (voyager, NAVY), (dart, SLATE), (sputnik, RUST), (zarya, AZURE), (webb, COAL),
]


def far(x, y):
    """How far out a place is, from 0 in the middle to 1 at the edge of the hexagon."""
    dx, dy = abs(x - MID), abs(y - MID)
    return max(dx / 33.2, (dx * 0.5 + dy * 0.866) / 33.2)


def patch(scene, color, edge):
    """The first edge has the color of the month, the second is silver, the third is gold."""
    line, band, stitch = [(PALE, color, WHITE), (WHITE, GRAY, NAVY), (GOLD, AMBER, WHITE)][edge]
    image = Image.new("RGBA", (N, N))
    for y in range(N):
        for x in range(N):
            d = far(x, y)
            if d > 1:
                continue
            around = math.atan2(y - MID, x - MID)
            if d > 0.965:
                tone = line
            elif d > 0.84:
                sewn = 0.885 < d < 0.92 and int((around / math.tau % 1) * 72) % 2
                tone = stitch if sewn else band
                if edge and d < 0.87:
                    tone = [None, STONE, BRONZE][edge]
            elif d > 0.81:
                tone = WHITE
            else:
                tone = scene.getpixel((x, y))[:3]
            image.putpixel((x, y), (*tone, 255))
    return image


def save(sheet, path):
    """With a list of its few colors, the file is a third of the size."""
    pixels = list(zip(*[iter(sheet.tobytes())] * 4))
    colors = sorted(set(pixels), key=lambda c: (c[3], c))
    small = Image.new("P", sheet.size)
    small.putpalette([v for c in colors for v in c[:3]])
    small.putdata(list(map({c: i for i, c in enumerate(colors)}.get, pixels)))
    small.save(path, optimize=True, transparency=bytes(c[3] for c in colors))
    print(path.name, sheet.size, len(colors), "colors")


if __name__ == "__main__":
    sheet = Image.new("RGBA", (N * len(SCENES), N * 3))
    for i, (draw, color) in enumerate(SCENES):
        scene = draw()
        for edge in range(3):
            sheet.paste(patch(scene, color, edge), (i * N, edge * N))
    save(sheet, Path(__file__).with_name("expeditions.png"))
