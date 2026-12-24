"""Draws the levels of the parts: levels-<ship>.png has a column for every part and a row
for each of the levels 2 to 5. They go on top of a ship that has all six parts.

    python space/art/levels.py        (needs Pillow)

A part's pixels are the ones that change when the ship doesn't have it. Level 2 gets a
light edge, 3 is carbon, 4 is gold, and 5 is black and gold with a glow. Flames move, so
they stay as they are.
"""
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
WIDTH, HEIGHT = 206, 252
SHIPS = ["plane", "rocket", "hauler", "ring"]
ENGINE, SHIELD, COMMS = 0, 4, 5
FULL = 63
# Where a part only throws its shadow on the ship: left, top, right, bottom.
SHADOWS = {("ring", 3): (158, 108, 190, 170)}

EDGE = (120, 220, 255)
GLOW = (255, 214, 110)
CARBON = [(8, 8, 12), (18, 18, 24), (30, 30, 38), (44, 44, 54), (62, 62, 76), (88, 90, 108), (138, 144, 168)]
GOLD = [(58, 30, 4), (110, 62, 10), (168, 104, 20), (214, 148, 36), (245, 190, 66), (255, 224, 128), (255, 246, 205)]


def pictures(ship, version):
    sheet = Image.open(HERE / f"{ship}-{version}.png").convert("RGBA")

    def picture(parts):
        left, top = parts % 8 * WIDTH, parts // 8 * HEIGHT
        return sheet.crop((left, top, left + WIDTH, top + HEIGHT)).load()

    return picture


def around(x, y):
    return [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]


def owners(ship):
    """Which part each pixel of the finished ship belongs to."""
    picture = pictures(ship, "a")
    full, flames = picture(FULL), pictures(ship, "b")(FULL)
    less = [picture(FULL & ~(1 << part)) for part in range(6)]
    places = [(x, y) for y in range(HEIGHT) for x in range(WIDTH)]
    burning = [place for place in places if full[place] != flames[place]]
    hot = {(x + i, y + j) for x, y in burning for i in range(-4, 5) for j in range(-4, 5) if i * i + j * j <= 17}

    owner = {}
    for place in places:
        if not full[place][3] or full[place] != flames[place]:
            continue
        change = [sum(abs(a - b) for a, b in zip(full[place], without[place])) for without in less]
        part = max(range(6), key=change.__getitem__)
        # On the rocket these two stand on the crew deck, and move when it's gone.
        if ship == "rocket":
            part = next((p for p in (COMMS, SHIELD) if change[p] > 40), part)
        left, top, right, bottom = SHADOWS.get((ship, part), (0, 0, 0, 0))
        shadow = left <= place[0] < right and top <= place[1] < bottom
        if change[part] > 40 and not shadow and not (part == ENGINE and place in hot):
            owner[place] = part

    seen = set()
    for start in list(owner):
        if start in seen:
            continue
        group = [start]
        seen.add(start)
        for place in group:
            for next_to in around(*place):
                if next_to not in seen and owner.get(next_to) == owner[start]:
                    seen.add(next_to)
                    group.append(next_to)
        if len(group) < 12:  # Only specks
            for place in group:
                del owner[place]
    return owner, full


def tone(ramp, color, more=1.0):
    light = more * (0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2]) / 255
    return ramp[min(len(ramp) - 1, int(light * len(ramp)))]


def is_gray(color):
    return max(color[:3]) - min(color[:3]) < 60


def stretched(color, colors):
    """Blue and red are dark, so their own range of light becomes the whole ramp."""
    lights = sorted(sum(c[:3]) for c in colors)
    low, high = lights[len(lights) // 20], lights[-1 - len(lights) // 20]
    part = min(1, max(0, (sum(color[:3]) - low) / max(1, high - low)))
    return tuple([int(255 * (0.2 + 0.62 * part))] * 3)


def draw(ship):
    owner, full = owners(ship)
    sheet = Image.new("RGBA", (6 * WIDTH, 4 * HEIGHT))
    pixels = sheet.load()
    for part in range(6):
        mine = [place for place, p in owner.items() if p == part]
        bright = [full[place] for place in mine if not is_gray(full[place])]
        colorful = len(bright) > len(mine) / 2
        for level in range(2, 6):
            left, top = part * WIDTH, (level - 2) * HEIGHT
            glow = {}
            for x, y in mine:
                color = full[x, y]
                gray = is_gray(color)
                even = color if gray else stretched(color, bright)
                outside = any(0 <= a < WIDTH and 0 <= b < HEIGHT and not full[a, b][3] for a, b in around(x, y))
                if level == 2:
                    new = EDGE if outside else color
                elif level == 3:
                    new = EDGE if outside else tone(CARBON, even) if gray or colorful else color
                elif level == 4:
                    new = tone(GOLD, even, 1 if gray else 1.1) if gray or colorful else color
                else:
                    new = tone(GOLD, even, 1.1) if gray else tone(CARBON, even)
                pixels[left + x, top + y] = (*new[:3], 255)
                if level < 5:
                    continue
                for i in range(-3, 4):
                    for j in range(-3, 4):
                        far, a, b = i * i + j * j, x + i, y + j
                        if far <= 10 and 0 <= a < WIDTH and 0 <= b < HEIGHT and not full[a, b][3]:
                            glow[a, b] = min(glow.get((a, b), 99), far)
            for (a, b), far in glow.items():
                pixels[left + a, top + b] = (*GLOW, 200 - 16 * far)
    sheet.quantize(255, method=Image.Quantize.FASTOCTREE).save(HERE / f"levels-{ship}.png", optimize=True)


if __name__ == "__main__":
    for name in SHIPS:
        draw(name)
