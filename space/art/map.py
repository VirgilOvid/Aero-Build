"""Draws the small pictures for the map of the Trip page (../galaxy.mjs) into map.png.

    python space/art/map.py        (needs Pillow)

They're made from the large ones on sheet.png and stars.png, in the colors of draw.py. Run it
again when one of those changes. map.json says where each one is.
"""
import json
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
COLORS = [tuple(bytes.fromhex(c)) for c in (
    "ffffff d1d1d1 959599 68686c 444447 1c1c20 609af6 288bff 1c67e3 0b3d91 0a2a66 04112e "
    "deebff a4c8fc ff5c52 f84034 be1c14 6e0804 fdd5d3 fa8c87"
).split()]
# On sheet.png, as in Art.jsx: left, top, width, height, and how wide it's here.
STOPS = {
    "earth": (152, 276, 108, 108, 20), "moon": (578, 388, 84, 84, 11), "mars": (470, 276, 96, 96, 15),
    "belt": (592, 486, 150, 70, 34), "jupiter": (162, 0, 128, 128, 34), "saturn": (568, 276, 160, 96, 46),
    "uranus": (0, 702, 104, 124, 27), "neptune": (368, 276, 100, 100, 25), "pluto": (106, 702, 76, 76, 13),
    "voyager": (184, 702, 132, 104, 32), "oort": (318, 702, 156, 104, 52), "centauri": (0, 276, 150, 110, 26),
}
SHIPS = {"plane": 164, "rocket": 194, "hauler": 224, "ring": 254}
WIDE = 256


def pixels(image):
    return zip(*[iter(image.tobytes())] * 4)


def small(image, width):
    """Smaller, and every pixel in one of the game's colors."""
    size = width, max(1, round(image.height * width / image.width))
    out = []
    for r, g, b, a in pixels(image.convert("RGBa").resize(size, Image.Resampling.BOX).convert("RGBA")):
        near = min(COLORS, key=lambda c: (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2)
        out.append((*near, 255) if a > 105 else (0, 0, 0, 0))
    made = Image.new("RGBA", size)
    made.putdata(out)
    return made


if __name__ == "__main__":
    sheet, stars = (Image.open(HERE / name).convert("RGBA") for name in ("sheet.png", "stars.png"))
    drawn = {name: small(sheet.crop((x, y, x + w, y + h)), wide) for name, (x, y, w, h, wide) in STOPS.items()}
    drawn |= {name: sheet.crop((x, 668, x + 28, 696)) for name, x in SHIPS.items()}
    for i, name in enumerate(json.loads((HERE / "stars.json").read_text())):
        x, y = i % 8 * 96, i // 8 * 96
        drawn[name] = small(stars.crop((x, y, x + 96, y + 96)), 20)
    at, x, y, row = {}, 0, 0, 0
    for name, image in drawn.items():
        if x + image.width > WIDE:
            x, y, row = 0, y + row + 1, 0
        at[name] = [x, y, *image.size]
        x, row = x + image.width + 1, max(row, image.height)
    out = Image.new("RGBA", (WIDE, y + row))
    for name, image in drawn.items():
        out.paste(image, tuple(at[name][:2]))
    colors = sorted(set(pixels(out)), key=lambda c: (c[3], c))
    flat = Image.new("P", out.size)
    flat.putpalette([v for c in colors for v in c[:3]])
    flat.putdata(list(map({c: i for i, c in enumerate(colors)}.get, pixels(out))))
    flat.save(HERE / "map.png", optimize=True, transparency=bytes(c[3] for c in colors))
    (HERE / "map.json").write_text(json.dumps(at) + "\n")
    print("map", out.size, len(drawn), "pictures")
