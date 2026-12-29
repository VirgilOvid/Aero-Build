"""Draws the outposts (../outposts.mjs) into two pictures.

    python space/art/outposts.py        (needs Pillow)

grounds.png has the ground of each kind of world (WORLDS) below each other, 360 by 84 pixels,
with a dark sky above. outposts.png has the five buildings beside each other, 48 by 64 pixels
each, and a row for each of the three styles. Colors and helpers come from draw.py. The light
comes from the top left, as everywhere.
"""
import math
import random
from pathlib import Path

from PIL import Image

from draw import AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE, noise

HERE = Path(__file__).parent
WIDE, HIGH = 360, 84
W, H = 48, 64
BLACK = (10, 10, 13)
GOLD = [(255, 236, 178), (246, 196, 92), (201, 143, 44), (128, 84, 22)]
# The only green in the game: life, far away from home.
LEAF = [(176, 236, 150), (94, 190, 96), (40, 128, 70), (18, 74, 48)]
# Light, usual, shade, deep shade
HULL = [WHITE, PALE, GRAY, STONE]
METAL = [PALE, GRAY, STONE, SLATE]
DARK = [STONE, SLATE, (46, 46, 52), COAL]
PAINT = {"red": [RED, EMBER, RUST, WINE], "blue": [SKY, BLUE, NAVY, DEEP], "gold": GOLD}


class Drawing:
    def __init__(self, wide=W, high=H):
        self.image = Image.new("RGBA", (wide, high))

    def dot(self, x, y, color):
        x, y = round(x), round(y)
        if color and 0 <= x < self.image.width and 0 <= y < self.image.height:
            self.image.putpixel((x, y), (*color, 255))

    def fill(self, left, top, right, bottom, color):
        """A color, or a function of x and y. All four edges belong to it."""
        for y in range(math.floor(top), math.ceil(bottom) + 1):
            for x in range(math.floor(left), math.ceil(right) + 1):
                self.dot(x, y, color(x, y) if callable(color) else color)

    def tube(self, left, top, right, bottom, tones, wide_top=None):
        """An upright cylinder, or a cone if the top is wider or narrower."""
        mid, half = (left + right) / 2, (right - left) / 2
        for y in range(top, bottom + 1):
            h = half if wide_top is None else wide_top / 2 + (half - wide_top / 2) * (y - top) / max(1, bottom - top)
            for x in range(math.ceil(mid - h), math.floor(mid + h) + 1):
                side = (x - mid) / max(h, 0.5)
                self.dot(x, y, tones[1 if side < -0.72 else 0 if side < -0.2 else 1 if side < 0.3 else 2 if side < 0.72 else 3])

    def dome(self, cx, base, r, tones, flat=1.0, skin=None):
        """Half a ball that lies on the row `base`."""
        for y in range(math.floor(base - r * flat), base + 1):
            for x in range(math.floor(cx - r), math.ceil(cx + r) + 1):
                dx, dy = (x - cx) / r, (y - base) / (r * flat)
                d = dx * dx + dy * dy
                if d > 1:
                    continue
                light = -0.55 * dx - 0.45 * dy + 0.65 * math.sqrt(1 - d)
                tone = 0 if light > 0.86 else 1 if light > 0.5 else 2 if light > 0.1 else 3
                self.dot(x, y, skin(x, y, tone, d) if skin else tones[tone])

    def ball(self, cx, cy, r, tones):
        for y in range(math.floor(cy - r), math.ceil(cy + r) + 1):
            for x in range(math.floor(cx - r), math.ceil(cx + r) + 1):
                dx, dy = (x - cx) / r, (y - cy) / r
                if dx * dx + dy * dy <= 1:
                    light = -0.55 * dx - 0.5 * dy + 0.65 * math.sqrt(1 - dx * dx - dy * dy)
                    self.dot(x, y, tones[0 if light > 0.84 else 1 if light > 0.45 else 2 if light > 0.05 else 3])

    def line(self, x0, y0, x1, y1, color, wide=1):
        steps = int(max(abs(x1 - x0), abs(y1 - y0), 1))
        for i in range(steps + 1):
            for w in range(wide):
                self.dot(x0 + (x1 - x0) * i / steps + w, y0 + (y1 - y0) * i / steps, color)

    def window(self, x, y, wide=2, high=2):
        self.fill(x, y, x + wide - 1, y + high - 1, SKY)
        self.dot(x, y, ICE)

    def lamp(self, x, y, color=RED):
        self.dot(x, y, color)
        self.dot(x, y + 1, STONE)

    def box(self, left, top, right, bottom, tones):
        """A container: light on top and on the left."""
        self.fill(left, top, right, bottom, lambda x, y: tones[0 if y == top else 3 if y == bottom else 2 if x >= right - 1 else 1])

    def shade(self, left, right, y=H - 1):
        """Where it touches the ground."""
        self.fill(left, y, right, y, BLACK)

    def plant(self, x, base, high, seed):
        rnd = random.Random(seed)
        self.line(x, base - high, x, base, LEAF[2])
        for y in range(base - high, base):
            for side in (-1, 1):
                if rnd.random() < 0.75:
                    long = rnd.choice((1, 1, 2))
                    for n in range(1, long + 1):
                        self.dot(x + side * n, y - (n > 1), LEAF[0 if side < 0 and n == long else 1])


def shuttle(d, cx, base, tones, high=26):
    """A small ship that has landed."""
    top = base - high
    d.tube(cx - 5, top + 9, cx + 5, base - 4, HULL)
    d.tube(cx - 5, top, cx + 5, top + 9, tones, wide_top=1)
    d.window(cx - 1, top + 12, 3, 3)
    d.fill(cx - 5, base - 9, cx + 5, base - 8, lambda x, y: tones[1 if x < cx + 2 else 2])
    for side, tone in ((-1, 1), (1, 3)):
        for n in range(5):
            d.fill(cx + side * (6 + n // 2), base - 9 + n * 2, cx + side * (6 + n // 2), base, tones[tone])
    d.tube(cx - 3, base - 3, cx + 3, base - 1, DARK, wide_top=4)


def pad(style):
    d = Drawing()
    if style == 0:
        shuttle(d, 24, 57, PAINT["red"])
        d.fill(5, 58, 43, 59, lambda x, y: PALE if y == 58 else GRAY)
        d.fill(3, 60, 45, 62, lambda x, y: STONE if x < 34 else SLATE)
        for x in range(6, 44, 6):
            d.fill(x, 61, x + 1, 61, RED if x % 12 else WHITE)
        for x in (4, 44):
            d.line(x, 53, x, 59, STONE)
            d.fill(x, 51, x, 52, RED)
    elif style == 1:
        # A tower with an arm that holds the ship
        for y in range(16, 60):
            d.dot(8, y, GRAY), d.dot(15, y, SLATE)
            if y % 7 == 2:
                d.fill(8, y, 15, y, STONE)
            d.dot(8 + (y - 2) % 7, y, STONE)
        d.lamp(11, 13), d.fill(8, 15, 15, 15, PALE)
        d.fill(15, 34, 22, 35, lambda x, y: PALE if y == 34 else STONE)
        shuttle(d, 29, 58, PAINT["blue"], 32)
        d.fill(4, 59, 44, 62, lambda x, y: METAL[0 if y == 59 else 1 if y == 60 else 2])
        d.fill(4, 61, 44, 61, lambda x, y: BLUE if (x // 3) % 2 else WHITE)
    else:
        shuttle(d, 24, 49, PAINT["gold"])
        d.fill(6, 50, 42, 52, lambda x, y: METAL[0 if y == 50 else 1 if x < 32 else 2])
        for x in range(8, 42, 5):
            d.dot(x, 51, GOLD[1])
        for x, lean in ((11, -4), (36, 4)):
            d.line(x, 53, x + lean, 62, STONE, 2)
        d.tube(20, 53, 28, 62, DARK)
        for x in (6, 42):
            d.lamp(x, 47, GOLD[0]), d.dot(x, 49, STONE)
    d.shade(3, 45)
    return d


def homes(style):
    d = Drawing()
    if style == 0:
        d.dome(33, 62, 12, HULL)
        d.dome(16, 62, 15, HULL, 1.1)
        d.fill(15, 41, 17, 46, lambda x, y: METAL[x - 14]), d.lamp(16, 39)
        d.fill(3, 56, 29, 57, lambda x, y: PAINT["red"][1 if x < 20 else 2] if abs(x - 16) < 14.4 else None)
        for x in (7, 13, 21):
            d.window(x, 51, 3, 3)
        for x in (33, 38):
            d.window(x, 56, 2, 3)
        d.fill(14, 58, 18, 62, SLATE), d.fill(15, 59, 17, 62, MIST)
    elif style == 1:
        d.box(5, 49, 42, 60, HULL), d.box(9, 37, 36, 48, PAINT["blue"]), d.box(17, 25, 41, 36, METAL)
        for x in (8, 14, 20, 33, 38):
            d.window(x, 53, 3, 3)
        for x in (13, 19, 25, 31):
            d.window(x, 41, 3, 3)
        for x in (21, 27, 33):
            d.window(x, 29, 3, 3)
        d.fill(26, 52, 30, 60, SLATE), d.fill(27, 53, 29, 60, MIST)
        for x in (7, 23, 39):
            d.fill(x, 61, x + 1, 62, STONE)
        d.line(36, 12, 36, 24, GRAY), d.lamp(36, 10)
        d.fill(37, 14, 40, 15, RED)
    else:
        d.tube(15, 20, 33, 62, HULL)
        d.dome(24, 20, 9.4, PAINT["gold"], 0.9)
        d.line(24, 4, 24, 11, GRAY), d.lamp(24, 3, GOLD[0])
        for top in (26, 38, 50):
            d.fill(11, top, 37, top + 3, lambda x, y: DARK[0 if y == top else 1 if x < 28 else 2])
            for x in range(12, 37, 4):
                d.dot(x, top + 1, GOLD[0]), d.dot(x + 1, top + 1, GOLD[1])
            for x in (18, 23, 28):
                d.window(x, top + 6, 2, 3)
    d.shade(4, 43)
    return d


def garden(style):
    d = Drawing()

    def glass(cx, base, r, flat=1.0):
        def skin(x, y, tone, far):
            old = d.image.getpixel((x, y)) if 0 <= x < W and 0 <= y < H else (0, 0, 0, 0)
            if far > 1 - 2.3 / r:
                return [WHITE, MIST, SKY, BLUE][tone]
            if tone == 0 and (x + y) % 2:
                return ICE
            return None if old[3] else (DEEP if tone < 3 else NIGHT)
        d.dome(cx, base, r, HULL, flat, skin)

    if style == 0:
        for x, high, seed in ((10, 9, 1), (15, 15, 2), (21, 20, 3), (27, 17, 4), (33, 21, 5), (38, 10, 6)):
            d.plant(x, 57, high, seed)
        for x, y in ((14, 47), (22, 43), (28, 46), (33, 41), (20, 50)):
            d.dot(x, y, RED)
        glass(24, 58, 20, 1.2)
        d.fill(3, 58, 45, 62, lambda x, y: HULL[0 if y == 58 else 1 if x < 30 else 2])
        d.fill(3, 60, 45, 60, lambda x, y: PAINT["red"][1 if x < 32 else 2])
    elif style == 1:
        # Three shelves behind glass
        d.fill(7, 24, 40, 58, NIGHT)
        for shelf, high in ((35, 7), (47, 8), (58, 7)):
            for i, x in enumerate(range(11, 40, 5)):
                d.plant(x, shelf - 1, high - (i * shelf) % 3, x + shelf)
                if (x + shelf) % 3 == 0:
                    d.dot(x + 1, shelf - 4, RED)
            d.fill(7, shelf, 40, shelf, GRAY)
        d.fill(6, 22, 41, 23, lambda x, y: HULL[0 if y == 22 else 1])
        for x in (6, 23, 40):
            d.fill(x, 24, x + 1, 58, lambda a, y: PALE if a == x else GRAY)
        for n in range(12):
            d.dot(12 + n // 2, 46 - n, MIST), d.dot(15 + n // 2, 46 - n, MIST)
        d.fill(5, 59, 42, 62, lambda x, y: PAINT["blue"][0 if y == 59 else 1 if x < 30 else 2])
        for x in range(9, 40, 6):
            d.dot(x, 21, GOLD[1]), d.dot(x, 20, GOLD[0])
    else:
        # A tree in a ball of glass
        d.line(24, 32, 24, 49, (120, 78, 52), 2), d.line(24, 38, 19, 33, (120, 78, 52)), d.line(25, 36, 30, 31, (120, 78, 52))
        for x, y, r in ((17, 29, 6), (24, 23, 7.5), (31, 28, 6.5)):
            d.ball(x, y, r, LEAF)
        for x, y in ((15, 30), (22, 25), (28, 22), (32, 31), (25, 30)):
            d.dot(x, y, RED), d.dot(x + 1, y, EMBER)
        for y in range(12, 51):
            for x in range(4, 45):
                far = math.hypot(x - 24.5, y - 31) / 19
                if far <= 1 and d.image.getpixel((x, y))[3] == 0:
                    d.dot(x, y, LEAF[3] if y > 47 else NIGHT)
                if 0.93 < far <= 1:
                    d.dot(x, y, WHITE if x + y < 44 else MIST if x < 34 else SKY if y < 40 else BLUE)
        d.line(12, 24, 16, 18, WHITE), d.line(12, 27, 13, 25, WHITE)
        d.tube(14, 50, 35, 54, METAL), d.tube(19, 55, 30, 59, DARK), d.tube(10, 60, 39, 62, METAL)
        d.fill(14, 52, 35, 52, lambda x, y: GOLD[1 if x < 28 else 2])
    d.shade(4, 44)
    return d


def power(style):
    d = Drawing()

    def panel(x, y, wide, high, lean):
        for row in range(high):
            left = x + lean * (high - row) / high
            for n in range(wide):
                edge = row in (0, high - 1) or n in (0, wide - 1)
                d.dot(left + n, y + row, PALE if edge else NAVY if n % 5 == 0 or row % 5 == 0 else AZURE if n + row < wide * 0.7 else BLUE)

    if style == 0:
        for x, y in ((4, 20), (4, 40)):
            panel(x, y, 32, 16, 7)
            d.fill(x + 16, y + 16, x + 18, y + 19, lambda a, b: METAL[a - x - 16])
        d.fill(20, 58, 22, 62, lambda x, y: METAL[x - 20])
        d.box(33, 52, 44, 62, HULL), d.fill(35, 55, 42, 55, RED), d.fill(35, 58, 38, 59, SLATE), d.lamp(41, 50)
    elif style == 1:
        # Two cooling towers and a red heart
        for left, top in ((3, 26), (28, 32)):
            for y in range(top, 62):
                half = 6 + 3.2 * ((y - top - 10) / 22) ** 2
                for x in range(math.ceil(left + 8 - half), math.floor(left + 8 + half) + 1):
                    side = (x - left - 8) / half
                    d.dot(x, y, HULL[1 if side < -0.7 else 0 if side < -0.1 else 1 if side < 0.35 else 2 if side < 0.75 else 3])
                    if top + 5 <= y <= top + 6:
                        d.dot(x, y, PAINT["blue"][1 if side < 0.3 else 2])
            d.fill(left + 4, top, left + 12, top, SLATE)
        rnd = random.Random(3)
        for cx, top in ((11, 24), (36, 30)):
            for n in range(26):
                y = top - rnd.uniform(0, 15)
                d.dot(cx + rnd.uniform(-3, 3) + (top - y) * 0.45, y, rnd.choice((PALE, GRAY, WHITE)))
        d.box(15, 46, 33, 62, DARK)
        d.ball(24, 54, 5.5, [WHITE, (255, 170, 160), RED, EMBER])
    else:
        # Mirrors send the light of the star to the top of a tower
        d.line(24, 14, 8, 50, GOLD[2]), d.line(24, 14, 41, 50, GOLD[2]), d.line(24, 14, 16, 54, GOLD[3]), d.line(24, 14, 33, 54, GOLD[3])
        d.tube(21, 18, 27, 62, METAL, wide_top=4)
        d.ball(24, 13, 6, [WHITE, WHITE, GOLD[0], GOLD[1]])
        for n in range(8):
            turn = math.tau * n / 8 + 0.4
            d.line(24 + 8 * math.cos(turn), 13 + 8 * math.sin(turn), 24 + 10 * math.cos(turn), 13 + 10 * math.sin(turn), GOLD[1])
        for x, y, lean in ((4, 48, 3), (12, 54, 3), (30, 54, -3), (38, 48, -3)):
            for n in range(6):
                d.line(x + lean * n / 5, y + n, x + 6 + lean * n / 5, y + n, ICE if n < 2 else MIST if n < 4 else SKY)
            d.fill(x + 4, y + 6, x + 4, 62, STONE)
    d.shade(4, 44)
    return d


def bowl(d, cx, cy, r, turn, tones, trim):
    """An antenna that looks to the upper left or right. `turn` is its direction."""
    ax, ay = math.cos(turn), math.sin(turn)
    for y in range(math.floor(cy - r), math.ceil(cy + r) + 1):
        for x in range(math.floor(cx - r), math.ceil(cx + r) + 1):
            u = (x - cx) * ax + (y - cy) * ay
            v = -(x - cx) * ay + (y - cy) * ax
            if abs(v) > r:
                continue
            rim = 0.34 * math.sqrt(r * r - v * v)
            back = -0.62 * math.sqrt(r * r - v * v)
            if abs(u) <= rim:
                # The inside
                edge = abs(u) > rim - 1.2 or abs(v) > r - 1.2
                d.dot(x, y, trim if edge else tones[3 if u * 0.8 - v * 0.5 > r * 0.12 else 2])
            elif back <= u < 0:
                d.dot(x, y, tones[0 if (x - cx) * 0.6 + (y - cy) * 0.6 < -r * 0.3 else 1 if (x - cx) < r * 0.3 else 2])
    d.line(cx, cy, cx + ax * r * 0.8, cy + ay * r * 0.8, PALE)
    d.fill(cx + ax * r * 0.8 - 0.5, cy + ay * r * 0.8 - 0.5, cx + ax * r * 0.8 + 0.5, cy + ay * r * 0.8 + 0.5, RED)


def dish(style):
    d = Drawing()
    if style == 0:
        d.tube(15, 44, 31, 62, HULL, wide_top=9)
        d.fill(14, 57, 32, 57, lambda x, y: PAINT["red"][1 if x < 25 else 2])
        d.window(22, 50, 3, 3)
        bowl(d, 22, 32, 17, -0.75, HULL, WHITE)
    elif style == 1:
        # A dome with a gap for the telescope
        d.fill(7, 44, 41, 62, lambda x, y: HULL[1 if x < 9 else 0 if x < 17 else 1 if x < 29 else 2 if x < 38 else 3])
        d.dome(24, 43, 18.5, HULL, 1.05)
        for n in range(20):
            y = 42 - n
            d.fill(26 + n * 0.1, y, 33 - n * 0.16, y, NIGHT)
        for n in range(15):
            d.fill(28 + n * 0.75, 35 - n, 32 + n * 0.75, 35 - n, lambda x, y: PAINT["blue"][0 if x < 30 + n * 0.75 else 2])
        d.fill(38, 20, 44, 21, lambda x, y: PALE if y == 20 else SKY)
        d.fill(6, 43, 42, 45, lambda x, y: PAINT["blue"][0 if y == 43 else 1 if x < 30 else 2])
        d.fill(13, 52, 18, 62, SLATE), d.fill(14, 53, 17, 62, MIST)
        d.window(25, 52, 3, 3), d.window(32, 52, 3, 3)
    else:
        # A mast with three small ones
        for y in range(8, 63):
            half = 2 + (y - 8) * 0.13
            d.dot(24 - half, y, PALE), d.dot(24 + half, y, STONE)
            if y % 6 == 0:
                d.fill(24 - half, y, 24 + half, y, GRAY)
            d.dot(24 - half + (y % 6) / 5 * 2 * half, y, SLATE)
        d.lamp(24, 4, GOLD[0]), d.line(24, 5, 24, 8, GRAY)
        bowl(d, 17, 25, 8.5, math.pi + 0.7, METAL, GOLD[1]), bowl(d, 33, 34, 9.5, -0.6, METAL, GOLD[1]), bowl(d, 15, 45, 7.5, math.pi + 0.5, METAL, GOLD[1])
        d.box(17, 54, 31, 62, HULL), d.window(20, 57, 3, 3), d.window(26, 57, 3, 3)
    d.shade(8, 40)
    return d


SAND = [(255, 240, 196), (244, 204, 120), (206, 152, 66), (138, 94, 38), (78, 50, 24)]
ROSE = [(255, 226, 232), (255, 164, 178), (232, 92, 116), (150, 40, 66), (72, 18, 38)]
SEA = [ICE, SKY, BLUE, NAVY, DEEP]


def ground(index, tones):
    d = Drawing(WIDE, HIGH)
    rnd = random.Random(index + 40)
    wave = noise(index + 60)
    # The sky, and hills far away
    for _ in range(70):
        d.dot(rnd.randrange(WIDE), rnd.randrange(58), rnd.choice((STONE, STONE, GRAY, SLATE, NAVY, WHITE)))
    far = lambda x: 66 - 7 * abs(wave(x / 5 - 36, 3, 6)) - 5 * abs(wave(x / 5 - 36, 20, 2.4)) - (abs(x - WIDE / 2) / WIDE) * 9
    near = lambda x: 72 + 1.6 * wave(x / 5 - 36, 30, 7)
    for x in range(WIDE):
        slope = far(x + 1) - far(x - 1)
        for y in range(math.floor(far(x)), HIGH):
            deep = (y - far(x)) / 12 + 0.3 * wave(x / 4 - 40, y / 2 - 30, 2)
            d.dot(x, y, tones[4] if deep > 0.35 or slope < -0.15 else tones[3])
        for y in range(math.floor(near(x)), HIGH):
            low = (y - near(x)) / (HIGH - near(x)) + 0.42 * wave(x / 5 - 36, y / 1.6 - 30, 2.2)
            d.dot(x, y, tones[0] if y < near(x) + 1 else tones[1] if low < 0.35 else tones[2] if low < 0.8 else tones[3])
    for _ in range(16):
        # Craters are flat, because the ground is seen from the side.
        x, y, r = rnd.randrange(WIDE), rnd.randrange(76, 83), rnd.uniform(3, 9)
        for a in range(math.floor(-r), math.ceil(r) + 1):
            for b in (-1, 0, 1):
                if (a / r) ** 2 + (b / 1.6) ** 2 <= 1:
                    d.dot(x + a, y + b, tones[3] if b < 1 else tones[0])
    for _ in range(26):
        x, y = rnd.randrange(WIDE), rnd.randrange(74, 83)
        d.fill(x, y, x + rnd.choice((1, 1, 2)), y, tones[0]), d.fill(x, y + 1, x + 2, y + 1, tones[3])
    return d


def glow(d, color, high=26, base=64):
    """Light above the horizon, before everything else is drawn."""
    rnd = random.Random(7)
    for y in range(base - high, base + 6):
        for x in range(WIDE):
            if rnd.random() < ((y - base + high) / high) ** 2 * 0.62:
                d.dot(x, y, color)


def behind(back, front):
    """The first drawing with the second one before it."""
    back.image.alpha_composite(front.image)
    return back


def rocky():
    return ground(0, [PALE, GRAY, STONE, SLATE, COAL])


def ocean():
    """A sandbank, and water all around it."""
    d = Drawing(WIDE, HIGH)
    glow(d, (12, 44, 100))
    rnd = random.Random(3)
    for _ in range(60):
        d.dot(rnd.randrange(WIDE), rnd.randrange(44), rnd.choice((STONE, GRAY, NAVY, WHITE)))
    for y in range(62, HIGH):
        d.fill(0, y, WIDE - 1, y, SEA[3] if y < 66 else SEA[2])
    d.fill(0, 62, WIDE - 1, 62, SEA[1])
    for cx, wide, high in ((34, 26, 7), (322, 34, 9), (262, 14, 4)):
        for x in range(cx - wide, cx + wide + 1):
            up = high * (1 - ((x - cx) / wide) ** 2)
            d.fill(x, 62 - up, x, 62, LEAF[3] if x > cx else LEAF[2])
    for _ in range(230):
        x, y = rnd.randrange(WIDE), rnd.randrange(64, HIGH)
        d.fill(x, y, x + rnd.randrange(2, 5 + (y - 60) // 4), y, rnd.choice((SEA[1], SEA[3], SEA[3], SEA[2], ICE if y > 74 else SEA[1])))
    wave = noise(80)
    for x in range(26, 335):
        edge = min(1, (x - 26) / 30, (334 - x) / 30)
        top, low = 73 - 2 * edge + 0.8 * wave(x / 6, 3, 5), 74 + 6 * edge + 1.4 * wave(x / 5, 9, 4)
        d.fill(x, low, x, low + 1, WHITE if x % 7 else ICE)
        for y in range(math.floor(top), math.floor(low)):
            d.dot(x, y, SAND[0] if y < top + 1 else SAND[1] if (y - top) / (low - top) + 0.4 * wave(x / 5, y / 2, 2) < 0.6 else SAND[2])
    return d


def tree(d, x, base, high, tones):
    for y in range(high):
        half = (y % max(4, high // 3)) * 0.55 + y * 0.16
        d.fill(x - half, base - high + y, x + half, base - high + y, lambda a, b: tones[0] if a < x - half * 0.3 else tones[1])
    d.fill(x, base, x, base + 1, SAND[4])


def forest():
    d = Drawing(WIDE, HIGH)
    glow(d, (12, 52, 38))
    d = behind(d, ground(1, [LEAF[0], LEAF[1], LEAF[2], LEAF[3], (10, 40, 28)]))
    rnd = random.Random(5)
    for n in range(74):
        x = n * 5 + rnd.randrange(-2, 3)
        tree(d, x, 66 + rnd.randrange(3), rnd.randrange(9, 19), [LEAF[3], (12, 48, 33)])
    for n in range(26):
        x = round(n * 14.4) + rnd.randrange(-4, 5)
        tree(d, x, 71 + rnd.randrange(2), rnd.randrange(14, 25), [LEAF[2], LEAF[3]])
    for _ in range(90):
        x, y = rnd.randrange(WIDE), rnd.randrange(74, 83)
        d.dot(x, y, LEAF[0]), d.dot(x, y - 1, LEAF[1])
    for _ in range(18):
        d.dot(rnd.randrange(WIDE), rnd.randrange(75, 83), rnd.choice((RED, WHITE, GOLD[1])))
    return d


def desert():
    d = Drawing(WIDE, HIGH)
    glow(d, (74, 44, 16))
    # Flat mountains far away
    for cx, wide, high in ((22, 26, 22), (86, 18, 15), (276, 30, 25), (338, 18, 17), (222, 12, 9)):
        for x in range(cx - wide, cx + wide + 1):
            up = min(high, (wide - abs(x - cx)) * 2.4)
            for y in range(math.floor(68 - up), 74):
                d.dot(x, y, SAND[3] if x < cx + wide * 0.35 and (y // 3) % 3 else SAND[4])
    wave = noise(61)
    for x in range(WIDE):
        dune = 69 - 4.5 * wave(x / 9, 2, 6)
        d.fill(x, dune, x, HIGH - 1, SAND[3] if wave((x + 3) / 9, 2, 6) > wave((x - 3) / 9, 2, 6) else SAND[2])
        near = 73 + 1.2 * wave(x / 6, 40, 7)
        for y in range(math.floor(near), HIGH):
            low = (y - near) / (HIGH - near) + 0.5 * wave(x / 14, y / 1.3, 1.6)
            d.dot(x, y, SAND[0] if y < near + 1 else SAND[1] if low < 0.55 else SAND[2] if low < 0.95 else SAND[3])
    rnd = random.Random(9)
    for x in (58, 128, 246, 306):
        d.line(x, 60, x, 72, LEAF[2], 2), d.line(x - 3, 64, x - 3, 67, LEAF[1]), d.line(x - 3, 67, x, 67, LEAF[2]), d.line(x + 4, 62, x + 4, 66, LEAF[3]), d.line(x + 2, 66, x + 4, 66, LEAF[3])
    for _ in range(45):
        d.dot(rnd.randrange(WIDE), rnd.randrange(38), rnd.choice((STONE, GRAY, WHITE)))
    return d


def lava():
    d = Drawing(WIDE, HIGH)
    glow(d, (86, 12, 8), 34)
    # Volcanoes
    for cx, high, wide in ((52, 34, 40), (300, 42, 46), (232, 18, 26)):
        for y in range(68 - high, 72):
            half = 5 + (y - 68 + high) / high * (wide - 5) * (0.55 + 0.45 * (y - 68 + high) / high)
            d.fill(cx - half, y, cx + half, y, lambda x, b: SLATE if x < cx - half * 0.35 else COAL if x < cx + half * 0.4 else NIGHT)
        d.fill(cx - 5, 68 - high, cx + 5, 69 - high, GOLD[0]), d.fill(cx - 4, 70 - high, cx + 4, 70 - high, RED)
        for n in range(high - 8):
            x = cx + 3 * math.sin(n / 4.5) + n * 0.12
            d.fill(x, 70 - high + n, x + 1, 70 - high + n, GOLD[1] if n < 6 else RED if n % 7 else EMBER)
        rnd = random.Random(cx)
        for _ in range(26):
            up = rnd.uniform(1, 15)
            d.dot(cx + rnd.gauss(0, 1 + up * 0.32), 67 - high - up, rnd.choice((RED, GOLD[1], EMBER)))
    d = behind(d, ground(3, [GRAY, SLATE, (48, 48, 54), COAL, BLACK]))
    rnd, wave = random.Random(12), noise(63)
    for _ in range(20):
        x, y = rnd.randrange(WIDE), rnd.randrange(75, 83)
        for n in range(rnd.randrange(10, 30)):
            d.dot(x + n, y + round(1.3 * wave(n / 3, x / 10, 1)), GOLD[1] if n % 6 == 2 else RED if n % 3 else EMBER)
    return d


def ice():
    d = Drawing(WIDE, HIGH)
    glow(d, (22, 52, 96))
    for cx, high, wide in ((30, 26, 24), (66, 15, 15), (330, 30, 28), (286, 19, 18), (118, 10, 12), (236, 12, 14)):
        for y in range(70 - high, 74):
            t = (y - 70 + high) / high
            left, right = cx - wide * t, cx + wide * 0.7 * t
            d.fill(left, y, right, y, lambda x, b: WHITE if x < left + 1.5 else ICE if x < cx - wide * 0.1 * t else MIST if x < cx + wide * 0.22 * t else SKY)
    return behind(d, ground(2, [WHITE, ICE, MIST, SKY, NAVY]))


def crystal():
    d = Drawing(WIDE, HIGH)
    glow(d, (60, 14, 40))
    rnd = random.Random(21)

    def shard(x, base, high, lean, wide):
        for n in range(high):
            t = n / high
            half = wide * (min(1, (1 - t) * 3.2)) / 2
            mid = x + lean * n
            d.fill(mid - half, base - n, mid + half, base - n, lambda a, b: ROSE[0] if a < mid - half + 1 else ROSE[1] if a < mid - half * 0.1 else ROSE[2] if a < mid + half * 0.55 else ROSE[3])

    for x in (14, 40, 72, 104, 236, 262, 296, 318, 346):
        for lean in (-0.42, 0.4, -0.05):
            shard(x + rnd.randrange(-3, 4), 73, rnd.randrange(12, 24) + (12 if abs(lean) < 0.1 else 0), lean, rnd.randrange(5, 9))
    d = behind(d, ground(4, [(150, 152, 190), (92, 94, 134), (62, 62, 98), (42, 40, 70), (26, 24, 46)]))
    for _ in range(26):
        x, y = rnd.randrange(WIDE), rnd.randrange(76, 83)
        d.line(x, y - 3, x, y, ROSE[1]), d.line(x + 1, y - 2, x + 1, y, ROSE[2])
    return d


WORLDS = [rocky, ocean, forest, desert, lava, ice, crystal]


if __name__ == "__main__":
    sheet = Image.new("RGBA", (W * 5, H * 3))
    for style in range(3):
        for i, building in enumerate((pad, homes, garden, power, dish)):
            sheet.paste(building(style).image, (i * W, style * H))
    sheet.save(HERE / "outposts.png", optimize=True)
    lands = Image.new("RGBA", (WIDE, HIGH * len(WORLDS)))
    for i, world in enumerate(WORLDS):
        lands.paste(world().image, (0, i * HIGH))
    lands.save(HERE / "grounds.png", optimize=True)
