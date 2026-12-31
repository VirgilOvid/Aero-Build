"""A small 3D renderer for pixel art, in the look of the first four ships. forms.py uses it.

A picture is made of solids. Each one is a shape (a turned profile, a cut-out plate or a
box) with a material, a place, and the number of the part that it belongs to. The ship's
axis is y, and its nose points up. The light comes from the upper left, edges get a dark
line, and the side away from the light a blue one.
"""
import numpy as np

# The size of a picture. It's drawn on a larger one, and then its middle is cut out.
PICTURE = 206, 252
WIDTH, HEIGHT = 286, 332
LINE = (23, 23, 27)
RIM = (96, 154, 246)
GRAY = [(23, 23, 27), (46, 46, 50), (68, 68, 71), (119, 119, 122), (185, 185, 187), (227, 227, 227), (255, 255, 255)]
# From dark to light. The colors are those of the first ships, so that paint.mjs knows them.
RAMPS = {
    "white": [GRAY[2], GRAY[3], GRAY[4], GRAY[5], GRAY[6], GRAY[6]],
    "gray": [GRAY[1], GRAY[2], GRAY[2], GRAY[3], GRAY[4], GRAY[5]],
    "dark": [GRAY[0], GRAY[0], GRAY[1], GRAY[1], GRAY[2], GRAY[3]],
    "red": [(90, 5, 0), (135, 7, 0), (196, 29, 20), (246, 65, 55), (246, 65, 55), (255, 92, 82)],
    "blue": [(10, 42, 102), (10, 42, 102), (11, 61, 145), (21, 82, 184), (28, 103, 227), (40, 139, 255)],
    "glass": [(10, 42, 102), (11, 61, 145), (28, 103, 227), (40, 139, 255), (96, 154, 246), (170, 210, 255)],
    "green": [(6, 52, 34), (10, 80, 46), (22, 116, 62), (46, 158, 80), (88, 198, 104), (150, 232, 140)],
    "gold": [(74, 40, 4), (122, 72, 8), (180, 116, 18), (226, 162, 34), (250, 204, 72), (255, 238, 160)],
}
LIGHT = np.array([-0.70, 0.40, 0.60])
LIGHT /= np.linalg.norm(LIGHT)


def turn(x=0, y=0, z=0):
    """A rotation in degrees: around z first, then x, then y."""
    a, b, c = np.radians([x, y, z])
    rx = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]])
    ry = np.array([[np.cos(b), 0, np.sin(b)], [0, 1, 0], [-np.sin(b), 0, np.cos(b)]])
    rz = np.array([[np.cos(c), -np.sin(c), 0], [np.sin(c), np.cos(c), 0], [0, 0, 1]])
    return ry @ rx @ rz


def polygon(points, x, y):
    """How far a place is from the edge of a polygon. Inside it's negative."""
    points = np.asarray(points, float)
    best = np.full(x.shape, np.inf)
    inside = np.zeros(x.shape, bool)
    for (ax, ay), (bx, by) in zip(points, np.roll(points, -1, axis=0)):
        ex, ey = bx - ax, by - ay
        px, py = x - ax, y - ay
        t = np.clip((px * ex + py * ey) / max(1e-9, ex * ex + ey * ey), 0, 1)
        best = np.minimum(best, (px - t * ex) ** 2 + (py - t * ey) ** 2)
        crosses = (ay > y) != (by > y)
        inside ^= crosses & (x < (bx - ax) * (y - ay) / np.where(by == ay, 1e-9, by - ay) + ax)
    return np.where(inside, -1, 1) * np.sqrt(best)


class Shape:
    """`far` says how far a place is from the shape, and `size` is the radius of a ball around it."""

    def __init__(self, far, size, middle=(0, 0, 0)):
        self.far, self.size, self.middle = far, size, np.asarray(middle, float)


def lathe(profile):
    """Turned around y. The profile goes from the bottom to the top, as [(radius, y)]."""
    points = [(-r, y) for r, y in reversed(profile)] + list(profile)
    ys = [y for _, y in profile]
    middle = (min(ys) + max(ys)) / 2
    size = max(np.hypot(r, y - middle) for r, y in profile)
    return Shape(lambda p: polygon(points, np.hypot(p[0], p[2]), p[1]), size, (0, middle, 0))


def tube(radius, height, top=None):
    return lathe([(radius, 0), (radius if top is None else top, height)])


def pill(radius, height, steps=5):
    """A tank with two round ends."""
    round_end = [(radius * np.sin(a), radius * (1 - np.cos(a))) for a in np.linspace(0, np.pi / 2, steps)]
    return lathe([(max(r, 0.01), y) for r, y in round_end] + [(max(r, 0.01), height - y) for r, y in reversed(round_end)])


def ball(radius):
    return Shape(lambda p: np.sqrt((p**2).sum(0)) - radius, radius)


def box(w, h, d, soft=0):
    half = np.array([w, h, d]) / 2 - soft

    def far(p):
        q = np.abs(p) - half[:, None]
        return np.sqrt((np.maximum(q, 0) ** 2).sum(0)) + np.minimum(q.max(0), 0) - soft

    return Shape(far, np.linalg.norm([w, h, d]) / 2)


def plate(points, thick):
    """A shape cut out of a plate, on the plane of x and y."""
    points = np.asarray(points, float)
    middle = (points.min(0) + points.max(0)) / 2

    def far(p):
        a, b = polygon(points, p[0], p[1]), np.abs(p[2]) - thick / 2
        return np.sqrt(np.maximum(a, 0) ** 2 + np.maximum(b, 0) ** 2) + np.minimum(np.maximum(a, b), 0)

    return Shape(far, np.hypot(np.linalg.norm(points - middle, axis=1).max(), thick), (*middle, 0))


def hoop(radius, thick, flat=None):
    """A ring around y. `flat` is its height, if it isn't round."""
    if flat is None:
        return Shape(lambda p: np.hypot(np.hypot(p[0], p[2]) - radius, p[1]) - thick, radius + thick)

    def far(p):
        a, b = np.abs(np.hypot(p[0], p[2]) - radius) - thick, np.abs(p[1]) - flat / 2
        return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0)

    return Shape(far, np.hypot(radius + thick, flat))


class Scene:
    """`tilt` is how far the nose leans towards us, `lean` how far to the right, and `spin`
    turns the ship around its axis."""

    def __init__(self, tilt=32, lean=16, spin=0, size=1.0):
        self.view = turn(z=-lean) @ turn(x=tilt) @ turn(y=spin)
        self.at, self.scale = (WIDTH / 2, HEIGHT / 2), size
        self.depth = np.full((HEIGHT, WIDTH), -1e9)
        self.color = np.zeros((HEIGHT, WIDTH, 3), int)
        self.part = np.full((HEIGHT, WIDTH), -1)
        self.solid = np.full((HEIGHT, WIDTH), -1)
        self.normal = np.zeros((HEIGHT, WIDTH, 3))
        self.count = 0
        self.fires = []

    def add(self, shape, material, at=(0, 0, 0), rot=None, part=6, detail=None, line=True):
        """`detail` gets the place on the shape and may return another material for it."""
        rot = np.eye(3) if rot is None else rot
        full = self.view @ rot * self.scale
        origin = self.view @ np.asarray(at, float) * self.scale
        middle = origin + full @ shape.middle
        reach = shape.size * self.scale + 1.5
        cx, cy = self.at[0] + middle[0], self.at[1] - middle[1]
        x0, x1 = max(0, int(cx - reach)), min(WIDTH, int(cx + reach) + 2)
        y0, y1 = max(0, int(cy - reach)), min(HEIGHT, int(cy + reach) + 2)
        self.count += 1
        if x0 >= x1 or y0 >= y1:
            return
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        sx, sy = gx.ravel() - self.at[0], self.at[1] - gy.ravel()
        back = np.linalg.inv(full)

        def local(z):
            return back @ np.stack([sx - origin[0], sy - origin[1], z - origin[2]])

        z = np.full(sx.shape, middle[2] + reach)
        alive = np.ones(sx.shape, bool)
        for _ in range(70):
            gap = shape.far(local(z)) * self.scale
            alive &= z > middle[2] - reach
            z = np.where(alive, z - np.maximum(gap, 0) * 0.98, z)
        hit = alive & (shape.far(local(z)) * self.scale < 0.12)
        if not hit.any():
            return
        p = local(z)
        e = 0.05
        normal = np.stack([shape.far(p + d[:, None]) - shape.far(p - d[:, None]) for d in np.eye(3) * e])
        normal = full @ normal
        normal /= np.linalg.norm(normal, axis=0) + 1e-9
        light = np.clip((LIGHT @ normal) * 0.68 + 0.36, 0, 0.999)

        names = np.full(sx.shape, material, object)
        if detail is not None:
            detail(p, back / np.linalg.norm(back, axis=1, keepdims=True) @ normal, names)
        color = np.zeros((len(sx), 3), int)
        for name in set(names[hit]):
            mine = names == name
            if isinstance(name, tuple):
                color[mine] = name
            else:
                # "white-" is white that is one step darker, for the lines between two panels.
                ramp = np.array(RAMPS[name.rstrip("-")])
                step = (light[mine] * len(ramp)).astype(int) - name.count("-")
                color[mine] = ramp[np.maximum(0, step)]
        rows, cols = gy.ravel().astype(int), gx.ravel().astype(int)
        front = hit & (z > self.depth[rows, cols])
        r, c = rows[front], cols[front]
        self.depth[r, c] = z[front]
        self.color[r, c] = color[front]
        self.part[r, c] = part
        self.solid[r, c] = self.count if line else 0
        self.normal[r, c] = normal.T[front]

    def fire(self, at, length, radius, color="blue", way=(0, -1, 0)):
        """A flame that starts at a nozzle. It's drawn at the end, in two versions."""
        self.fires.append((np.asarray(at, float), length, radius, color, np.asarray(way, float)))

    def _flames(self, version):
        """The marked colors of flames.py, or paint.mjs would take a flame for the hull."""
        layer = {}
        for n, (at, length, radius, tone, way) in enumerate(self.fires):
            length, radius = length * (1.12 if version == 0 else 0.98), radius * 1.12
            start = self.view @ at * self.scale
            axis = self.view @ way * self.scale
            flat = np.hypot(axis[0], axis[1])
            ux, uy = axis[0] / flat, -axis[1] / flat
            sx, sy = self.at[0] + start[0], self.at[1] - start[1]
            long, wide = length * flat, radius * self.scale
            colors = [(255, 255, 254), (96, 154, 247), (40, 139, 254), (11, 61, 144)] if tone == "blue" else [(255, 255, 254), (250, 140, 134), (246, 65, 54), (135, 7, 1)]
            for y in range(max(0, int(sy - wide * 2 - 2)), min(HEIGHT, int(sy + long + wide * 2))):
                for x in range(max(0, int(sx - long - wide)), min(WIDTH, int(sx + long + wide))):
                    dx, dy = x + 0.5 - sx, y + 0.5 - sy
                    along, across = dx * ux + dy * uy, dx * -uy + dy * ux
                    if not -wide * 0.3 <= along <= long:
                        continue
                    t = max(0, along / long)
                    # Swelling like beads, and thinner towards the tip.
                    beat = np.cos(along / wide * 3.1 - (0 if version == 0 else 2.4) + n)
                    edge = wide * (1 - t) ** 0.75 * (0.92 + 0.12 * beat)
                    if abs(across) > edge or edge < 0.45:
                        continue
                    if self.solid[y, x] >= 0 and self.depth[y, x] > start[2] - 2:
                        continue
                    k = abs(across) / edge
                    core = (0.78 + 0.18 * beat) * (1 - t * 0.55) if t < 0.72 else 0
                    step = 0 if k < core else 1 if k < core + 0.3 and t < 0.6 else 2 if t < 0.86 else 3
                    if across > 0 and step == 1:
                        step = 2
                    layer[y, x] = colors[step]
        return layer

    def pictures(self):
        """Two pictures as rows of RGBA, and the part of each pixel (255 where there's none)."""
        solid, depth = self.solid, self.depth
        there = solid >= 0
        color = self.color.copy()
        part = np.where(there, self.part, 255)

        def moved(a, dx, dy, fill):
            out = np.full(a.shape, fill)
            out[max(0, dy):HEIGHT + min(0, dy), max(0, dx):WIDTH + min(0, dx)] = a[max(0, -dy):HEIGHT + min(0, -dy), max(0, -dx):WIDTH + min(0, -dx)]
            return out

        dark = np.zeros(there.shape, bool)
        rim = np.zeros(there.shape, bool)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            other, z = moved(solid, dx, dy, -1), moved(depth, dx, dy, -1e9)
            # A line on what lies behind.
            dark |= there & (other >= 0) & (other != solid) & (z > depth + 1.2)
            if (dx, dy) in ((-1, 0), (0, -1)):
                rim |= there & (other < 0)
        # Two surfaces of one solid that meet at an edge: its lighter side shines.
        rim &= (self.normal @ np.array([0.8, -0.45, 0.2])) > -0.15
        color[dark] = LINE
        color[rim] = RIM
        out = []
        for version in (0, 1):
            picture = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
            picture[there, :3] = color[there]
            picture[there, 3] = 255
            for (y, x), c in self._flames(version).items():
                picture[y, x] = (*c, 255)
            out.append(picture)
        rows, cols = np.nonzero(out[0][..., 3] | out[1][..., 3])
        wide, high = PICTURE
        self.room = wide - np.ptp(cols) - 1, high - np.ptp(rows) - 1
        assert min(self.room) >= 8, f"It's too large for the picture: {self.room}"
        left, top = (cols.min() + cols.max() + 1 - wide) // 2, (rows.min() + rows.max() + 1 - high) // 2
        assert 0 <= left <= WIDTH - wide and 0 <= top <= HEIGHT - high, "It's too far from the middle"
        return [a[top : top + high, left : left + wide] for a in (*out, part.astype(np.uint8))]
