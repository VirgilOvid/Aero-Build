"""Draws the stops that came after the first set, in its style, and adds them to sheet.png.

    python space/art/draw.py        (needs Pillow)

Everything is drawn pixel by pixel from a few flat tones. The light comes from the top
left, and a thin rim shines at the bottom right. Art.jsx knows where each drawing is.
"""
import math
import random
from pathlib import Path

from PIL import Image

SHEET = Path(__file__).with_name("sheet.png")
TOP = 700  # The height of the first set.
WHITE, PALE, GRAY, STONE, SLATE, COAL = (
    (255, 255, 255), (209, 209, 209), (149, 149, 153), (104, 104, 108), (68, 68, 71), (28, 28, 32),
)
SKY, AZURE, BLUE, NAVY, DEEP, NIGHT = (
    (96, 154, 246), (40, 139, 255), (28, 103, 227), (11, 61, 145), (10, 42, 102), (4, 17, 46),
)
ICE, MIST = (222, 235, 255), (164, 200, 252)
RED, EMBER, RUST, WINE = (255, 92, 82), (248, 64, 52), (190, 28, 20), (110, 8, 4)


def noise(seed):
    """Smooth random values from -1 to 1 for a place on the drawing."""
    rnd = random.Random(seed)
    grid = {}

    def at(x, y):
        return grid.setdefault((x, y), rnd.uniform(-1, 1))

    for y in range(-40, 41):
        for x in range(-40, 41):
            at(x, y)

    def value(x, y, size):
        x, y = x / size, y / size
        left, top = math.floor(x), math.floor(y)
        u, v = x - left, y - top
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        upper = at(left, top) * (1 - u) + at(left + 1, top) * u
        lower = at(left, top + 1) * (1 - u) + at(left + 1, top + 1) * u
        return upper * (1 - v) + lower * v

    return value


def ball(image, cx, cy, r, tones, rim, seed, rough=0.12, size=16, skin=None):
    """A planet. `tones` go from light to dark. `skin(x, y, light, tone)` can change a tone."""
    wave = noise(seed)
    for y in range(math.floor(cy - r), math.ceil(cy + r) + 1):
        for x in range(math.floor(cx - r), math.ceil(cx + r) + 1):
            dx, dy = (x - cx) / r, (y - cy) / r
            d = math.hypot(dx, dy)
            if d > 1 - 0.4 / r:
                continue
            dz = math.sqrt(1 - d * d)
            light = -0.52 * dx - 0.5 * dy + 0.69 * dz
            light += rough * (0.7 * wave(x, y, size) + 0.3 * wave(x + 99, y, size / 3))
            tone = min(len(tones) - 1, max(0, int((1 - light) / 1.35 * len(tones))))
            color = tones[tone]
            if skin:
                color = skin(dx, dy, tone, color)
            angle = math.degrees(math.atan2(dy, dx))
            if d > 1 - 2.2 / r and -12 < angle < 100:
                color = rim
            image.putpixel((x, y), (*color, 255))


def ring(image, cx, cy, wide, high, turn, color, front, thick=1.6):
    """Half a thin ring: the part before or behind the planet."""
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    for y in range(image.height):
        for x in range(image.width):
            dx, dy = x - cx, y - cy
            u, v = dx * c + dy * s, -dx * s + dy * c
            far = math.hypot(u / wide, v / high)
            slope = math.hypot(u / wide**2, v / high**2) / max(far, 1e-6)
            if abs(far - 1) / max(slope, 1e-6) < thick / 2 and (v > 0) == front:
                image.putpixel((x, y), (*color, 255))


def uranus():
    image = Image.new("RGBA", (104, 124))
    ring(image, 52, 62, 59, 15, 98, GRAY, False)
    wave = noise(6)

    def skin(dx, dy, tone, color):
        # Hardly any clouds, only a few bright streaks along its spin, from top to bottom.
        across = dx * 0.99 + dy * 0.14
        streak = abs(across + 0.18) < 0.035 and -0.3 < dy < 0.12 or abs(across - 0.3) < 0.03 and 0.1 < dy < 0.4
        return WHITE if streak and wave(dx * 42, dy * 42, 3) > -0.35 else color

    tones = [ICE, ICE, MIST, MIST, SKY, SKY, BLUE, DEEP, NIGHT]
    ball(image, 52, 62, 42, tones, ICE, 5, rough=0.13, size=20, skin=skin)
    ring(image, 52, 62, 59, 15, 98, PALE, True)
    return image


def pluto():
    image = Image.new("RGBA", (76, 76))
    wave = noise(21)
    tones = [PALE, (178, 172, 172), GRAY, STONE, SLATE, COAL, (14, 14, 18)]

    def skin(dx, dy, tone, color):
        # The bright plain in the shape of a heart, and the dark red land beside it.
        c, s = math.cos(0.3), math.sin(0.3)
        x, y = (dx - 0.12) * c + (dy - 0.12) * s, (dy - 0.12) * c - (dx - 0.12) * s
        x, y = x / 0.42 + 0.08 * wave(dx * 37, dy * 37, 5), -y / 0.42
        if x * x + (1.2 * y - 0.75 * math.sqrt(abs(x))) ** 2 < 1.1:
            return [WHITE, WHITE, WHITE, ICE, PALE, STONE, COAL][tone]
        if dy + 0.25 * wave(dx * 37, dy * 37, 9) > 0.28 and dx + 0.3 * wave(dy * 37, 50, 6) < 0.3:
            return [EMBER, RUST, RUST, WINE, WINE, (56, 4, 2), (30, 2, 2)][tone]
        return color

    ball(image, 38, 38, 36, tones, PALE, 21, rough=0.22, size=11, skin=skin)
    return image


def line(image, x0, y0, x1, y1, color, wide=1):
    steps = max(abs(x1 - x0), abs(y1 - y0), 1)
    for i in range(steps + 1):
        x, y = round(x0 + (x1 - x0) * i / steps), round(y0 + (y1 - y0) * i / steps)
        for a in range(wide):
            for b in range(wide):
                if 0 <= x + a < image.width and 0 <= y + b < image.height:
                    image.putpixel((x + a, y + b), (*color, 255))


def voyager():
    image = Image.new("RGBA", (132, 104))
    # The long boom with the magnetometer, as a lattice.
    for i in range(0, 58, 6):
        x, y = 78 + i * 50 / 58, 62 + i * 36 / 58
        line(image, round(x), round(y), round(x + 5), round(y + 1), STONE)
        line(image, round(x), round(y + 4), round(x + 5), round(y + 3), SLATE)
    line(image, 78, 60, 128, 96, GRAY)
    line(image, 76, 64, 126, 100, STONE)
    # The power supply on one side, the cameras on the other.
    line(image, 50, 66, 22, 90, GRAY, 2)
    for n in range(3):
        x, y = 32 - n * 9, 80 + n * 8
        for dy in range(8):
            line(image, x - 4, y + dy - 2, x + 4, y + dy - 2, [GRAY, STONE, SLATE, COAL][dy // 2])
    line(image, 78, 52, 104, 40, GRAY, 2)
    for dy in range(12):
        line(image, 102, 33 + dy, 114, 33 + dy, [PALE, GRAY, STONE, SLATE][dy // 3])
    line(image, 112, 35, 117, 35, AZURE, 3)
    # The body with ten sides, and the golden record in the red of the game.
    for dy in range(18):
        inset = max(0, dy - 13)
        for x in range(46 + inset, 83 - inset):
            tone = [PALE, GRAY, STONE, SLATE, COAL][min(4, (x - 46) // 8)]
            image.putpixel((x, 56 + dy), (*(COAL if (x - 46) % 8 == 7 else tone), 255))
    for y in range(-5, 6):
        for x in range(-5, 6):
            if x * x + y * y <= 27:
                color = WHITE if x * x + y * y <= 1 else RED if x + y < 0 else EMBER
                image.putpixel((62 + x, 65 + y), (*color, 255))
    # The dish looks back to Earth, at the top left.
    c, s = math.cos(math.radians(-24)), math.sin(math.radians(-24))
    for y in range(104):
        for x in range(132):
            u, v = (x - 60) * c + (y - 32) * s, -(x - 60) * s + (y - 32) * c
            outer, inner = math.hypot(u / 38, v / 25), math.hypot(u / 36, (v + 1) / 22.5)
            if v > 0 and outer <= 1 and inner > 1:
                image.putpixel((x, y), (*(STONE if u < 8 else SLATE), 255))
            elif inner <= 1:
                light = 0.5 * u / 36 + 0.55 * v / 22.5 + 0.15 * inner
                tone = [SLATE, STONE, GRAY, PALE, WHITE][min(4, max(0, int((light + 0.75) * 3.3)))]
                image.putpixel((x, y), (*(GRAY if abs(inner - 0.62) < 0.03 else tone), 255))
            elif outer <= 1:
                image.putpixel((x, y), (*WHITE, 255))
    for x0, y0 in ((38, 36), (74, 20), (68, 44)):
        line(image, x0, y0, 52, 12, PALE)
    for dy in range(6):
        line(image, 48, 9 + dy, 56, 9 + dy, [WHITE, PALE, GRAY][dy // 2])
    return image


def rock(image, cx, cy, r, seed, tones):
    """A lump of ice."""
    rnd = random.Random(seed)
    bumps = [rnd.uniform(0.78, 1.08) for _ in range(9)]
    wave = noise(seed)
    for y in range(math.floor(cy - r * 1.1), math.ceil(cy + r * 1.1) + 1):
        for x in range(math.floor(cx - r * 1.1), math.ceil(cx + r * 1.1) + 1):
            dx, dy = (x - cx) / r, (y - cy) / r
            turn = (math.atan2(dy, dx) / math.tau % 1) * 9
            i, part = int(turn) % 9, turn % 1
            edge = bumps[i] * (1 - part) + bumps[(i + 1) % 9] * part
            d = math.hypot(dx, dy) / edge
            if d > 1 or not (0 <= x < image.width and 0 <= y < image.height):
                continue
            light = -0.55 * dx - 0.5 * dy + 0.6 * math.sqrt(1 - d * d) + 0.35 * wave(x, y, max(2.5, r / 2.4))
            tone = min(len(tones) - 1, max(0, int((1 - light) / 1.6 * len(tones))))
            image.putpixel((x, y), (*tones[tone], 255))


def oort():
    image = Image.new("RGBA", (156, 104))
    ice = [WHITE, ICE, MIST, SKY, BLUE, NAVY, NIGHT]
    stone = [PALE, GRAY, STONE, SLATE, NAVY, NIGHT]
    # Two comets, with tails that point away from the light.
    for cx, cy, long, wide in ((58, 38, 74, 11), (22, 74, 34, 5)):
        for y in range(104):
            for x in range(156):
                along = (x - cx) * 0.86 + (y - cy) * 0.5
                across = abs(-(x - cx) * 0.5 + (y - cy) * 0.86)
                width = wide * (1 - 0.45 * along / long)
                if 0 < along < long and across < width:
                    fade = along / long + 0.5 * across / width
                    # The tail thins out in a checkered pattern, like the light of the stars.
                    if fade < 0.42 or (fade < 0.75 and (x + y) % 2 == 0) or (x % 2 == 0 and y % 2 == 0 and fade < 1.15):
                        color = ICE if fade < 0.22 else MIST if fade < 0.4 else SKY if fade < 0.7 else BLUE
                        image.putpixel((x, y), (*color, 255))
    rock(image, 56, 36, 15, 3, ice)
    rock(image, 20, 73, 7, 8, ice)
    for cx, cy, r, seed, tones in (
        (108, 22, 9, 11, stone), (136, 40, 6, 12, ice), (92, 88, 8, 13, stone), (60, 84, 5, 14, ice),
        (16, 26, 5, 15, stone), (142, 86, 7, 16, stone), (84, 8, 3.4, 17, ice), (120, 94, 3.2, 18, ice),
        (34, 10, 3, 19, stone), (8, 52, 2.6, 20, ice), (148, 14, 3, 22, stone), (42, 96, 2.6, 23, stone),
    ):
        rock(image, cx, cy, r, seed, tones)
    return image


#: Where each drawing goes.
PLACES = [(uranus, 0), (pluto, 106), (voyager, 184), (oort, 318)]

if __name__ == "__main__":
    first = Image.open(SHEET).convert("RGBA").crop((0, 0, 780, TOP))
    drawings = [(draw.__name__, left, draw()) for draw, left in PLACES]
    sheet = Image.new("RGBA", (780, TOP + 2 + max(d.height for _, _, d in drawings)))
    sheet.paste(first, (0, 0))
    for name, left, drawing in drawings:
        sheet.paste(drawing, (left, TOP + 2))
        print(f"  {name}: [{left}, {TOP + 2}, {drawing.width}, {drawing.height}],")
    # With a list of its few colors, the file is a third of the size.
    pixels = list(zip(*[iter(sheet.tobytes())] * 4))
    colors = sorted(set(pixels), key=lambda c: (c[3], c))
    small = Image.new("P", sheet.size)
    small.putpalette([v for c in colors for v in c[:3]])
    small.putdata(list(map({c: i for i, c in enumerate(colors)}.get, pixels)))
    small.save(SHEET, optimize=True, transparency=bytes(c[3] for c in colors))
    print("sheet", sheet.size, len(colors), "colors")
