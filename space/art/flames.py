"""Marks the flames in the pictures of the ships, for the paint shop (../paint.mjs).

    python space/art/flames.py        (needs Pillow)

Flames and hull have the same white, red and blue. So every pixel of a flame gets a color
that is one step off, which nobody can see. Run it once after a ship's picture changes,
before levels.py. A second run changes nothing.
"""
import math
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
WIDTH, HEIGHT = 206, 252
# How far each ship is turned, in degrees.
TURNS = {"plane": 22, "rocket": 16, "hauler": 15, "ring": 15}
# The colors of flames, from the middle to the edge. The blue ones and the red ones.
FLAMES = [(255, 255, 255), (96, 154, 246), (40, 139, 255), (28, 103, 227), (21, 82, 184), (11, 61, 145), (10, 42, 102), (250, 140, 135), (246, 65, 55), (196, 29, 20), (135, 7, 0)]


def marked(color):
    return color[0], color[1], color[2] ^ 1


def save(sheet, path):
    """With exactly the colors that it has. Pillow's own way would mix the ones that are close."""
    data = [pixel if pixel[3] else (0, 0, 0, 0) for pixel in sheet.get_flattened_data()]
    colors = sorted(set(data), key=lambda color: color[3])
    index = {color: i for i, color in enumerate(colors)}
    small = Image.new("P", sheet.size)
    small.putpalette([part for color in colors for part in color[:3]])
    small.putdata([index[pixel] for pixel in data])
    small.save(path, optimize=True, transparency=0)


def mark(ship):
    turn = math.radians(TURNS[ship])
    sheets = [Image.open(HERE / f"{ship}-{version}.png").convert("RGBA") for version in "ab"]
    pixels = [sheet.load() for sheet in sheets]
    colors = set(FLAMES) | {marked(color) for color in FLAMES}
    plain = {marked(color): color for color in FLAMES}
    for parts in range(64):
        left, top = parts % 8 * WIDTH, parts // 8 * HEIGHT
        # The rows along the ship, each as wide as a pixel, and where the flame moves there.
        moving = {}
        changed = {}
        found = set()
        place = {}
        for y in range(HEIGHT):
            for x in range(WIDTH):
                a, b = (p[left + x, top + y] for p in pixels)
                row = round(x * math.cos(turn) + y * math.sin(turn))
                along = y * math.cos(turn) - x * math.sin(turn)
                place.setdefault(row, []).append((along, x, y))
                same = a[3] == b[3] and plain.get(a[:3], a[:3]) == plain.get(b[:3], b[:3])
                if not same and any(c[3] and c[:3] in colors for c in (a, b)):
                    changed[x, y] = row, along
        for (x, y), (row, along) in changed.items():
            # A speck elsewhere isn't a flame.
            if sum((x + i, y + j) in changed for i in range(-2, 3) for j in range(-2, 3)) > 6:
                moving.setdefault(row, []).append(along)
        for row, spots in moving.items():
            near = [n for n in range(row - 1, row + 2) if n in moving]
            first, last = min(min(moving[n]) for n in near), max(max(moving[n]) for n in near)
            for along, x, y in place[row]:
                if along < first - 5 or along > last + 16:
                    continue
                for p in pixels:
                    color = p[left + x, top + y]
                    if color[3] and color[:3] in FLAMES:
                        p[left + x, top + y] = (*marked(color[:3]), 255)
                        found.add((x, y))
        # What is still white in the middle of a flame belongs to it.
        for _ in range(8):
            for x, y in sorted({(x + i, y + j) for x, y in found for i in (-1, 0, 1) for j in (-1, 0, 1)} - found):
                if not (0 <= x < WIDTH and 0 <= y < HEIGHT) or sum((x + i, y + j) in found for i in (-1, 0, 1) for j in (-1, 0, 1)) < 4:
                    continue
                for p in pixels:
                    color = p[left + x, top + y]
                    if color[3] and color[:3] in FLAMES:
                        p[left + x, top + y] = (*marked(color[:3]), 255)
                        found.add((x, y))
    for sheet, version in zip(sheets, "ab"):
        save(sheet, HERE / f"{ship}-{version}.png")


if __name__ == "__main__":
    for name in TURNS:
        mark(name)
