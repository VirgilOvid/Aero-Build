"""Draws the crew (../crew.mjs), 72 by 72 pixels each, into crew.png: a row for each
person, and a column for each rank. The first column is the one who isn't aboard yet.

    python space/art/crew.py        (needs Pillow)

It uses the colors of draw.py. The light comes from the top left, as everywhere.
"""
import math
from pathlib import Path

from PIL import Image

from draw import AZURE, BLUE, COAL, DEEP, EMBER, GRAY, ICE, MIST, NAVY, NIGHT, PALE, RED, RUST, SKY, SLATE, STONE, WHITE, WINE, noise

N = 72
BLACK = (10, 10, 13)
GOLD = [(255, 236, 178), (246, 196, 92), (201, 143, 44), (128, 84, 22)]
# Light, usual, shade, deep shade
SKIN = {
    "fair": [(255, 226, 208), (244, 194, 168), (212, 148, 122), (158, 98, 80)],
    "rosy": [(255, 218, 200), (247, 184, 160), (218, 136, 114), (160, 88, 74)],
    "tan": [(240, 196, 154), (217, 160, 114), (176, 118, 76), (122, 76, 48)],
    "gold": [(250, 214, 168), (232, 184, 132), (194, 140, 92), (138, 92, 58)],
    "brown": [(190, 132, 94), (156, 100, 66), (114, 68, 44), (74, 42, 28)],
    "dark": [(142, 92, 66), (110, 68, 46), (78, 46, 32), (48, 28, 20)],
}
# The suit's cloth, its trim, and the color of the mark on the chest.
CLOTH = {
    "gray": [PALE, GRAY, STONE, SLATE],
    "white": [WHITE, PALE, GRAY, STONE],
    "blue": [SKY, BLUE, NAVY, DEEP],
    "carbon": [STONE, SLATE, (46, 46, 52), COAL],
    "black": [SLATE, COAL, BLACK, BLACK],
}
SUITS = [
    ("gray", [PALE, STONE, SLATE, COAL]),
    ("white", [SKY, BLUE, NAVY, DEEP]),
    ("white", [RED, EMBER, RUST, WINE]),
    ("blue", [WHITE, PALE, GRAY, STONE]),
    ("carbon", [RED, EMBER, RUST, WINE]),
    ("white", GOLD),
    ("black", GOLD),
]


class Portrait:
    def __init__(self):
        self.image = Image.new("RGBA", (N, N))

    def dot(self, x, y, color):
        if 0 <= x < N and 0 <= y < N:
            self.image.putpixel((int(x), int(y)), (*color, 255))

    def fill(self, inside, color):
        """`color` is one color, or a function of x and y that may also give None."""
        for y in range(N):
            for x in range(N):
                if inside(x, y):
                    tone = color(x, y) if callable(color) else color
                    if tone:
                        self.dot(x, y, tone)

    def oval(self, cx, cy, rx, ry, tones, dark=0.0, wave=None, rough=0.0, only=lambda x, y: True):
        """A round shape: lit from the top left, in four tones."""
        def tone(x, y):
            dx, dy = (x - cx) / rx, (y - cy) / ry
            dz = math.sqrt(max(0, 1 - dx * dx - dy * dy))
            light = -0.5 * dx - 0.45 * dy + 0.72 * dz - dark + (rough * wave(x, y, 3) if wave else 0)
            return tones[0 if light > 0.78 else 1 if light > 0.36 else 2 if light > 0.02 else 3]
        self.fill(lambda x, y: ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 and only(x, y), tone)

    def rows(self, left, top, rows, colors):
        """Small things, drawn letter by letter."""
        for y, row in enumerate(rows):
            for x, letter in enumerate(row):
                if letter != " ":
                    self.dot(left + x, top + y, colors[letter])


def suit(p, rank):
    name, trim = SUITS[rank]
    cloth = CLOTH[name]
    wide = lambda y: 13 + 17 * math.sin(min(1, (y - 50) / 13) * math.pi / 2)

    def tone(x, y):
        side = (x - 35.5) / 30
        light = 0.75 - 0.75 * side - 0.02 * (y - 50) - (0.35 if abs(x - 35.5) > wide(y) - 2 and side > 0 else 0)
        return cloth[0 if light > 1.05 else 1 if light > 0.62 else 2 if light > 0.22 else 3]
    p.fill(lambda x, y: y >= 51 and abs(x - 35.5) <= wide(y), tone)
    # The seams of the arms
    for y in range(60, N):
        for side in (-1, 1):
            p.dot(35.5 + side * (18.5 + (y - 60) * 0.12), y, cloth[3])
    # The yoke over the shoulders, from the third suit on
    if rank >= 2:
        p.fill(
            lambda x, y: y >= 51 and wide(y) - 5 <= abs(x - 35.5) <= wide(y) and y < 66,
            lambda x, y: trim[0 if x < 20 and y < 60 else 1 if x < 36 else 2 if y < 60 else 3],
        )
    # The ring for the helmet
    for rx, ry, top, tones in ((15.5, 6.2, 52.5, trim), (12.5, 4.2, 51.5, cloth)):
        p.fill(
            lambda x, y, rx=rx, ry=ry, top=top: ((x - 35.5) / rx) ** 2 + ((y - top) / ry) ** 2 <= 1,
            lambda x, y, t=tones: t[0 if x < 27 else 1 if x < 38 else 2 if x < 46 else 3],
        )
    p.fill(lambda x, y: ((x - 35.5) / 10.5) ** 2 + ((y - 50.5) / 3.2) ** 2 <= 1, cloth[3])
    # The mark: a bar on the chest that grows with the rank
    for i in range(rank + 1):
        x, y = 22 + 3 * (i % 4), 64 + 3 * (i // 4)
        for a, b in ((0, 0), (1, 0), (0, 1), (1, 1)):
            p.dot(x + a, y + b, trim[0 if a + b == 0 else 1])
    # The hose at the other side
    p.fill(lambda x, y: 44 <= x <= 51 and 63 <= y <= 69, cloth[3])
    p.fill(lambda x, y: 45 <= x <= 50 and 64 <= y <= 68, trim[2])
    p.fill(lambda x, y: 45 <= x <= 47 and 64 <= y <= 65, trim[0])


def head(p, skin, wide=11.5, tall=14.5, cy=33):
    tones = SKIN[skin]
    p.fill(lambda x, y: abs(x - 35.5) <= 5 and 42 <= y <= 52, lambda x, y: tones[3 if x > 33 or y < 47 else 2])
    for side in (-1, 1):
        p.oval(35.5 + side * wide, cy + 2, 2.6, 3.8, tones, dark=0.2 if side < 0 else 0.55)
    # Narrower at the chin
    p.fill(
        lambda x, y: ((x - 35.5) / (wide if y < cy + 3 else wide * (1 - 0.018 * (y - cy - 3)))) ** 2 + ((y - cy) / tall) ** 2 <= 1,
        lambda x, y: tones[
            0 if -0.6 * (x - 35.5) / wide - 0.35 * (y - cy) / tall > 0.36
            else 1 if -0.75 * (x - 35.5) / wide - 0.3 * (y - cy) / tall > -0.42
            else 2 if -0.8 * (x - 35.5) / wide - 0.3 * (y - cy) / tall > -0.82 else 3
        ],
    )


def face(p, skin, eyes=NIGHT, brow=COAL, mouth="smile", y=33):
    tones = SKIN[skin]
    for x in (29, 39):
        p.rows(x, y, ["WEEW", "WEEW", " EE "], {"W": WHITE, "E": eyes})
        p.dot(x + 1, y, WHITE)
        p.rows(x, y - 1, ["dddd"], {"d": tones[3]})
    p.rows(28, y - 5, [" bbbb", "bb   "], {"b": brow})
    p.rows(39, y - 5, ["bbbb ", "   bb"], {"b": brow})
    p.rows(34, y + 1, ["  2", "  2", " 22", "0222"], {"2": tones[2], "0": tones[0]})
    mouths = {
        "smile": (31, ["m       m", " mmmmmmm ", "  lllll  "]),
        "grin": (31, ["mmmmmmmmm", "mWWWWWWWm", " mmmmmmm "]),
        "calm": (32, [" mmmmm ", "  lll  "]),
        "side": (32, ["      m", "mmmmmm ", " lll   "]),
        "open": (32, ["mmmmmmm", "mWWWWWm", " mrrrm ", "  mmm  "]),
    }
    left, rows = mouths[mouth]
    p.rows(left, y + 8, rows, {"m": tones[3], "l": tones[2], "W": WHITE, "r": EMBER})


def juno(p, rank):
    hair = [WHITE, PALE, GRAY, STONE]
    p.oval(35.5, 12, 7.5, 6.5, hair)  # The bun
    p.oval(35.5, 28, 14, 15, hair)
    suit(p, rank)
    head(p, "fair")
    face(p, "fair", brow=GRAY, mouth="smile", eyes=NAVY)
    # Hair over the forehead, parted to the side
    p.oval(35.5, 27, 13.5, 13.5, hair, only=lambda x, y: y < 22 + abs(x - 30) * 0.42)
    # Round glasses
    for cx in (30.5, 40.5):
        p.fill(lambda x, y, cx=cx: 3.7 <= math.hypot(x - cx, y - 34) <= 4.9, EMBER)
    p.rows(35, 33, ["rr"], {"r": EMBER})


def ines(p, rank):
    hair, wave = [(110, 74, 58), (70, 44, 36), (44, 27, 24), (24, 15, 16)], noise(5)
    p.oval(35.5, 36, 18, 22, hair, wave=wave, rough=0.5)
    suit(p, rank)
    head(p, "tan")
    face(p, "tan", brow=(44, 27, 24), mouth="calm")
    curl = lambda x, y: y < 24 + 1.5 * math.sin(x * 0.9) + (abs(x - 38) * 0.35)
    p.oval(35.5, 28, 15, 15, hair, wave=wave, rough=0.5, only=curl)
    for side in (-1, 1):
        p.oval(35.5 + side * 14, 42, 4, 11, hair, dark=0.1 + 0.2 * side, wave=wave, rough=0.5)
    p.rows(43, 20, ["  s  ", " sSs ", "sSWSs", " sSs ", "  s  "], {"s": AZURE, "S": SKY, "W": WHITE})  # A pin like a compass


def otto(p, rank):
    beard, wave = [(255, 160, 110), (226, 106, 62), (170, 66, 36), (108, 38, 22)], noise(9)
    suit(p, rank)
    head(p, "rosy", wide=13, tall=15)
    # A full beard around the mouth
    p.oval(35.5, 42, 13.8, 11, beard, wave=wave, rough=0.45, only=lambda x, y: y > 40 - max(0, abs(x - 35.5) - 8) * 1.6)
    face(p, "rosy", brow=(170, 66, 36), mouth="smile", eyes=NAVY)
    p.rows(29, 39, ["  bbbb bbbb  ", " bbbbbbbbbbb ", "bb         bb"], {"b": (170, 66, 36)})
    # Goggles on the forehead
    p.fill(lambda x, y: 22 <= y <= 24 and abs(x - 35.5) <= 12, lambda x, y: SLATE if y < 23 else COAL)
    for cx in (29.5, 41.5):
        p.fill(lambda x, y, cx=cx: math.hypot(x - cx, y - 22.5) <= 5.2, STONE)
        p.fill(lambda x, y, cx=cx: math.hypot(x - cx, y - 22.5) <= 3.8, lambda x, y, cx=cx: ICE if x + y < cx + 20.5 else SKY if x + y < cx + 23.5 else BLUE)


def mika(p, rank):
    hair = [(92, 104, 140), (44, 48, 66), (24, 26, 38), (13, 14, 22)]
    p.oval(35.5, 27, 13.6, 14.5, hair)
    suit(p, rank)
    head(p, "gold")
    face(p, "gold", brow=(24, 26, 38), mouth="side")
    # Short hair that stands up at the front
    p.oval(35.5, 25, 13.8, 12.5, hair, only=lambda x, y: y < 23 + (0 if 27 < x < 45 else 6) + (x % 4 < 2))
    top = lambda x: 13 - 3 * math.sin((x - 25) / 6) - (3 if x % 5 < 3 else 0) - (1 if x % 5 == 1 else 0)
    p.fill(lambda x, y: 26 <= x <= 45 and top(x) <= y <= 20, lambda x, y: hair[0 if x % 5 == 0 and x < 40 else 1 if x < 36 else 2])
    # A headset with a microphone
    p.fill(lambda x, y: 14.6 <= math.hypot(x - 35.5, (y - 30) * 0.95) <= 16.2 and y < 30, lambda x, y: PALE if x < 34 else GRAY)
    for x, tones in ((20, (RED, EMBER)), (47, (EMBER, RUST))):
        p.fill(lambda a, b, x=x: x <= a <= x + 4 and 29 <= b <= 39 and not (a in (x, x + 4) and b in (29, 39)), lambda a, b, x=x, t=tones: t[0 if a < x + 2 else 1])
    for step in range(11):
        p.dot(22 + step * 0.75, 39 + step * 0.42 + (0 if step < 8 else 0.4), GRAY)
    p.fill(lambda x, y: 29 <= x <= 31 and 43 <= y <= 45, STONE)


def amara(p, rank):
    hair, wave = [(96, 74, 74), (58, 42, 46), (34, 24, 30), (18, 13, 18)], noise(21)
    p.oval(35.5, 25, 21, 20, hair, wave=wave, rough=0.6)
    suit(p, rank)
    head(p, "dark")
    face(p, "dark", brow=(24, 15, 14), mouth="grin")
    p.oval(35.5, 21, 17, 13, hair, wave=wave, rough=0.6, only=lambda x, y: y < 23 + abs(x - 35.5) * 0.35 + wave(x, y, 2))
    # A sprig in the hair: the only green on board
    leaf = {"g": (108, 214, 120), "G": (46, 150, 78), "d": (24, 92, 52)}
    p.rows(44, 5, ["     ggg", "   ggggG", "  gggGG ", " ggGGd  ", " gGd ggg", "  dgggGG", "  dGGG  ", " d      "], leaf)


def kit(p, rank):
    hair = [(255, 246, 208), (248, 216, 134), (214, 166, 78), (150, 106, 44)]
    p.oval(35.5, 28, 13.6, 14, hair)
    suit(p, rank)
    head(p, "brown", wide=11)
    face(p, "brown", brow=(74, 42, 28), mouth="open")
    # A cap, worn backwards, with a tuft of hair
    p.oval(35.5, 26, 13.4, 14.5, [SKY, BLUE, NAVY, DEEP], only=lambda x, y: y <= 21)
    p.fill(lambda x, y: 21 <= y <= 23 and abs(x - 35.5) <= 13.4, lambda x, y: WHITE if x < 34 else PALE)
    p.rows(30, 22, [" hhHHh  ", "hhHhHHh ", " hH hH H", "  h  H  "], {"h": hair[1], "H": hair[0]})


PEOPLE = {"juno": (juno, NAVY), "ines": (ines, RUST), "otto": (otto, NAVY), "mika": (mika, RUST), "amara": (amara, NAVY), "kit": (kit, RUST)}
RANKS = len(SUITS)


def photo(draw, back, rank):
    """`rank` counts from 1. 0 is only an outline."""
    p = Portrait()
    draw(p, max(0, rank - 1))
    lower = DEEP if back == NAVY else WINE
    result = Image.new("RGBA", (N, N))
    for y in range(N):
        for x in range(N):
            if min(x, N - 1 - x) + min(y, N - 1 - y) < 3:
                continue  # Corners
            pixel = p.image.getpixel((x, y))
            if pixel[3]:
                color = pixel[:3] if rank else (40, 40, 46)
            elif not rank:
                color = COAL
            elif any(p.image.getpixel((min(N - 1, max(0, x + a)), min(N - 1, y + b)))[3] for a, b in ((-1, 0), (1, 0), (0, 1), (0, -(y > 0)))):
                color = NIGHT if back == NAVY else (52, 3, 2)  # An outline, or a red suit is lost in front of red
            else:
                # Lit from behind, dithered
                d = math.hypot(x - 30, y - 26) / 46
                color = back if d < 0.62 or d < 0.8 and (x + y) % 2 == 0 or d < 0.95 and x % 2 == 0 and y % 2 == 0 else lower
            result.putpixel((x, y), (*color, 255))
    return result


def main():
    sheet = Image.new("RGBA", (N * (RANKS + 1), N * len(PEOPLE)))
    for row, (draw, back) in enumerate(PEOPLE.values()):
        for rank in range(RANKS + 1):
            sheet.paste(photo(draw, back, rank), (rank * N, row * N))
    sheet = sheet.quantize(255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE) if len(sheet.getcolors(9999)) > 256 else sheet
    sheet.save(Path(__file__).with_name("crew.png"), optimize=True)


if __name__ == "__main__":
    main()
