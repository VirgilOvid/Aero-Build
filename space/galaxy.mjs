// The map of the Trip page: a small 3D galaxy in pixels, on a plain canvas. It has three levels,
// each 9 times as large as the one before, and the zoom goes smoothly through them:
//   0  the first trip, around the Sun
//   1  the stars of the voyages, around the Sun too, where they really are
//   2  the galaxy
// One unit is as large as the level says. y is up, and the galaxy lies flat at y = 0.
import { STARS } from "./stars.mjs";

export const LEVELS = ["Planets", "Stars", "Galaxy"];
const TIMES = 9;
const D = Math.PI / 180;
const clamp = (n, from, to) => Math.min(to, Math.max(from, n));
const mul = (place, times) => place.map((n) => n * times);

/** The first trip: distance from the Sun, angle and height. They're chosen so that all stops can
 * be seen and tapped, because a true map would be empty. Alpha Centauri is one of the stars. */
const FIRST = {
  earth: [2.3, 285, 0],
  moon: [2.9, 344, 0.1],
  mars: [3.8, 29, 0],
  belt: [4.9, 68, 0],
  jupiter: [6.2, 107, 0],
  saturn: [7.6, 146, 0],
  uranus: [8.8, 181, 0],
  neptune: [9.9, 214, 0],
  pluto: [10.8, 244, 0.9],
  voyager: [11.6, 272, 2.2],
  oort: [12.9, 300, 1.2],
};
const RINGS = ["earth", "mars", "jupiter", "saturn", "uranus", "neptune"];
/** The stars in the sky: right ascension in hours and declination in degrees. */
const SKY = {
  centauri: [14.66, -60.8],
  barnard: [17.96, 4.7],
  wolf359: [10.94, 7],
  lalande: [11.06, 36],
  luyten726: [1.65, -18],
  ross154: [18.83, -23.8],
  ross248: [23.7, 44.2],
  lacaille: [23.1, -35.9],
  ross128: [11.8, 0.8],
  sirius: [6.75, -16.7],
  epseridani: [3.55, -9.5],
  cygni61: [21.12, 38.7],
  procyon: [7.66, 5.2],
  epsindi: [22.06, -56.8],
  tauceti: [1.73, -15.9],
  kapteyn: [5.2, -45],
  gliese581: [15.32, -7.7],
  altair: [19.85, 8.9],
  vega: [18.62, 38.8],
  fomalhaut: [22.96, -29.6],
  pollux: [7.76, 28],
  arcturus: [14.26, 19.2],
  trappist: [23.11, -5],
  capella: [5.28, 46],
  pegasi51: [22.96, 20.8],
  teegarden: [2.88, 16.9],
  gliese876: [22.89, -14.3],
  oph70: [18.09, 2.5],
  etacas: [0.82, 57.8],
  betapic: [5.79, -51.1],
  aldebaran: [4.6, 16.5],
};
const LIGHT_YEARS = { centauri: 4.4, ...Object.fromEntries(STARS.map((star) => [star.id, star.lightYears])) };
/** Light-years on the map, pressed together a little, so the near stars aren't on top of each other. */
const spread = (years) => 2.5 * years ** 0.42;

/** Right ascension, declination and light-years as a place beside the galaxy's plane. The middle of
 * the galaxy is on the x axis. */
function starAt(hours, declination, years) {
  // The galaxy's north pole, and the angle from it to the sky's
  const [poleHours, poleUp, turn] = [192.85948 * D, 27.12825 * D, 122.93192 * D];
  const a = hours * 15 * D - poleHours,
    d = declination * D;
  const up = Math.sin(d) * Math.sin(poleUp) + Math.cos(d) * Math.cos(poleUp) * Math.cos(a);
  const along = turn - Math.atan2(Math.cos(d) * Math.sin(a), Math.sin(d) * Math.cos(poleUp) - Math.cos(d) * Math.sin(poleUp) * Math.cos(a));
  const flat = Math.sqrt(1 - up * up),
    far = spread(years);
  return [far * flat * Math.cos(along), far * up, far * flat * Math.sin(along)];
}
export const STOP_PLACES = Object.fromEntries(
  Object.entries(FIRST).map(([id, [far, angle, up]]) => [id, [far * Math.cos(angle * D), up, far * Math.sin(angle * D)]]),
);
export const STAR_PLACES = Object.fromEntries(Object.entries(SKY).map(([id, at]) => [id, starAt(...at, LIGHT_YEARS[id])]));
const STOP_IDS = Object.keys(STOP_PLACES);

/** How the camera must turn so that these stars are as far apart on the screen as they can be. */
export function clearest(ids, pitch) {
  let best = [0, 0];
  for (let yaw = 0; yaw < 2 * Math.PI; yaw += 10 * D) {
    const seen = ids.map((id) => {
      const [x, y, z] = STAR_PLACES[id];
      return [x * Math.sin(yaw) - z * Math.cos(yaw), y * Math.cos(pitch) - (x * Math.cos(yaw) + z * Math.sin(yaw)) * Math.sin(pitch)];
    });
    const gap = Math.min(...seen.flatMap((a, i) => seen.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))));
    if (gap > best[0]) best = [gap, yaw];
  }
  return best[1];
}

/** How many places a way has from one stop to the next */
const STEPS = 22;
/** A smooth way through places. */
function curve(places) {
  const out = [];
  for (let i = 0; i < places.length - 1; i++) {
    const [a, b, c, d] = [places[i - 1] ?? places[i], places[i], places[i + 1], places[i + 2] ?? places[i + 1]];
    for (let k = 0; k < STEPS; k++) {
      const t = k / STEPS;
      out.push(
        b.map((_, n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3)),
      );
    }
  }
  return [...out, places.at(-1)];
}
/** From star to star the ship flies in an arc. */
function arc(from, to, steps = 40) {
  const high = 0.16 * Math.hypot(...from.map((n, i) => n - to[i]));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return from.map((n, k) => n + (to[k] - n) * t + (k === 1 ? high * 4 * t * (1 - t) : 0));
  });
}

// The galaxy, 100,000 light-years wide, on its level, and how far its middle is from the Sun
const [WIDE, MIDDLE] = [21, 5.4];
// Side of the clouds' square, which repeats, and of the galaxy's
const [CLOUD, DISC] = [256, 512];
/** As the canvas has them in memory */
const inks = (...list) => Uint32Array.from(list, (c) => 0xff000000 | (parseInt(c.slice(4), 16) << 16) | (parseInt(c.slice(2, 4), 16) << 8) | parseInt(c.slice(0, 2), 16));
const COOL = inks("000000", "04112e", "0a2a66", "0b3d91", "1c67e3", "609af6", "a4c8fc", "deebff", "ffffff");
const WARM = inks("000000", "240302", "6e0804", "be1c14", "f84034", "fa8c87", "fdd5d3", "ffffff", "ffffff");
const INK = Object.fromEntries(
  Object.entries({ red: "f64137", tint: "288bff", white: "ffffff", gray: "959599", slate: "444447", sky: "609af6", rose: "fa8c87", navy: "0b3d91" }).map(([name, ink]) => [name, inks(ink)[0]]),
);
/** Which pixels of every 4 by 4 get the next color first */
const GRAIN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);

/** How the ships are turned in their drawings */
const SHIP_TURN = 22.6 * D;

let space = null;
/** The galaxy, its clouds and loose stars, made once from a seed. */
function makeSpace() {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const grid = Float32Array.from({ length: CLOUD * CLOUD }, random);
  /** Smooth noise that repeats after `n` cells, a power of 2. */
  const noise = (x, y, n) => {
    const i = x | 0,
      j = y | 0,
      u = x - i,
      v = y - j,
      s = u * u * (3 - 2 * u),
      t = v * v * (3 - 2 * v);
    const last = Math.min(n, CLOUD) - 1,
      a = i & last,
      b = (i + 1) & last,
      c = (j & last) * CLOUD,
      d = ((j + 1) & last) * CLOUD;
    return (grid[c + a] * (1 - s) + grid[c + b] * s) * (1 - t) + (grid[d + a] * (1 - s) + grid[d + b] * s) * t;
  };
  const rough = (x, y, n) => noise(x, y, n) * 0.5 + noise(x * 2, y * 2, n * 2) * 0.27 + noise(x * 4, y * 4, n * 4) * 0.15 + noise(x * 8, y * 8, n * 8) * 0.08;
  const fog = Float32Array.from({ length: CLOUD * CLOUD }, (_, i) => rough((i % CLOUD) / 16, Math.floor(i / CLOUD) / 16, 16));
  const cloud = fog.map((n) => Math.max(0, n - 0.52) * 3.4);

  const disc = new Float32Array(DISC * DISC),
    warm = new Float32Array(DISC * DISC);
  for (let y = 0; y < DISC; y++)
    for (let x = 0; x < DISC; x++) {
      const X = ((x + 0.5) / DISC - 0.5) * 2,
        Y = ((y + 0.5) / DISC - 0.5) * 2,
        r = Math.sqrt(X * X + Y * Y) + 1e-6;
      if (r > 0.93) continue;
      const n = fog[((y & 255) << 8) | (x & 255)];
      // Two bright arms and two faint ones, a bar and the core
      const turn = 2 * (Math.atan2(Y, X) - Math.log(r / 0.2) / 0.27 + (n - 0.5) * 0.9);
      // Multiplied, because powers take several times as long.
      const a = 0.5 + 0.5 * Math.cos(turn),
        b = 1 - a,
        arm = a * a * a + 0.5 * b * b * b * b * b;
      const bar = r > 0.6 ? 0 : Math.exp(-25 * (X * 0.8 + Y * 0.6) * (X * 0.8 + Y * 0.6) - 178 * (Y * 0.8 - X * 0.6) * (Y * 0.8 - X * 0.6));
      const core = r > 0.5 ? 0 : Math.exp(-r * r * 59);
      const rim = Math.min(1, (0.93 - r) / 0.4),
        edge = rim * Math.sqrt(rim);
      const arms = (arm * (0.2 + 1.15 * n) * Math.exp(-r / 0.62) * 1.15 + 0.07 * Math.exp(-r / 0.4)) * edge * (r > 0.12 ? 1 : 0.6);
      disc[y * DISC + x] = Math.min(1, arms + 0.5 * bar * (0.6 + 0.8 * n) + 0.42 * core);
      warm[y * DISC + x] = Math.min(1, Math.exp(-r * r * 17.4) * 1.1 + (arm > 0.55 && n > 0.6 ? (n - 0.6) * 7 : 0));
    }
  /** Around the plane, for all levels */
  const loose = Array.from({ length: 1500 }, () => {
    const a = random() * 2 * Math.PI,
      far = 46 * Math.sqrt(random()),
      kind = random();
    const color = kind < 0.05 ? "white" : kind < 0.24 ? "sky" : kind < 0.32 ? "rose" : kind < 0.6 ? "gray" : "slate";
    return [far * Math.cos(a), (random() + random() + random() - 1.5) * 5, far * Math.sin(a), color, random()];
  });
  /** So far away that only turning moves them */
  const far = Array.from({ length: 520 }, () => {
    const up = random() * 2 - 1,
      a = random() * 2 * Math.PI,
      flat = Math.sqrt(1 - up * up),
      kind = random();
    return [flat * Math.cos(a), up, flat * Math.sin(a), kind < 0.08 ? "white" : kind < 0.2 ? "sky" : kind < 0.5 ? "gray" : "slate", random()];
  });
  return { cloud, disc, warm, loose, far };
}

/** Draws the map into the canvas in `root`, and puts the buttons with a `data-id` where their
 * places are. The first child of such a button is its name.
 *
 * `art` has where the drawings are on `image`. `px` is how many CSS pixels a pixel of the map has.
 * `view` is where the camera starts: { z, yaw, pitch }. `pad` tells how much of the map something
 * else covers: [top, right, bottom, left].
 * `still` is for riders who don't want movement. `onLevel` hears of every new level. */
export class Galaxy {
  constructor(root, { image, art, px = 2, view, pad = () => [0, 0, 0, 0], still = false, onLevel = () => {} }) {
    Object.assign(this, { root, image, art, px, pad, still, onLevel, ...view, trip: null, picked: "", tick: 0, spots: {}, labels: [] });
    space ??= makeSpace();
    this.canvas = root.querySelector("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.ends = new AbortController();
    this.listen(this.ends.signal);
    image.addEventListener("load", () => this.draw(), { signal: this.ends.signal });
    this.watch = new ResizeObserver(() => this.size());
    this.watch.observe(root);
    this.size();
    // Only the flame and a few stars move by themselves.
    if (!still) this.beat = setInterval(() => document.hidden || this.flying || (this.tick++, this.draw(true)), 250);
  }
  end() {
    clearInterval(this.beat);
    cancelAnimationFrame(this.asked);
    this.halt();
    this.watch.disconnect();
    this.ends.abort();
  }

  /** `trip` is what the rider has done: { reached: [ids], next: id, part, weeks, choice: [{ id, weeks }], ship }.
   * `part` is how much of the way to the next one is done. `picked` has corners around it. */
  show(trip, picked) {
    Object.assign(this, { trip, picked });
    this.measure();
    this.draw();
  }
  /** Asking for the size of a text makes the browser lay out the page, so not in every frame. */
  measure() {
    const { next, choice, reached } = this.trip;
    const rank = (id) => (id === this.picked ? 0 : id === next || choice.some((star) => star.id === id) ? 1 : id === reached.at(-1) ? 2 : reached.includes(id) ? 3 : 4);
    this.labels = [...this.root.querySelectorAll("[data-id]")]
      .map((el) => {
        const { id, quiet } = el.dataset,
          text = el.firstElementChild;
        return { el, id, text, rank: rank(id), quiet: quiet === "true" && id !== this.picked, width: text.offsetWidth / this.px, height: text.offsetHeight / this.px };
      })
      .sort((a, b) => a.rank - b.rank);
    // Where two are close, a tap is for the one that matters more.
    for (const { el, rank } of this.labels) el.style.zIndex = 5 - rank;
  }
  size() {
    const { clientWidth, clientHeight } = this.root;
    this.W = Math.max(2, Math.ceil(clientWidth / this.px)) & ~1;
    this.H = Math.max(2, Math.ceil(clientHeight / this.px)) & ~1;
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.data = this.ctx.createImageData(this.W, this.H);
    this.buffer = new Uint32Array(this.data.data.buffer);
    this.ground = new Uint32Array(this.W * this.H);
    this.draw();
  }

  /** One finger or the mouse turns the map, two fingers and the wheel zoom. */
  listen(signal) {
    const on = (name, act, more) => this.root.addEventListener(name, act, { signal, ...more });
    const down = new Map();
    let gap = 0,
      moved = 0;
    on("pointerdown", (e) => {
      this.halt();
      down.set(e.pointerId, [e.clientX, e.clientY]);
      gap = moved = 0;
    });
    on("pointermove", (e) => {
      const was = down.get(e.pointerId);
      if (!was) return;
      const [x, y] = [e.clientX - was[0], e.clientY - was[1]];
      // A tap on a place moves a little too. From here on it's no tap, so the button must not hear of it.
      if (!moved && Math.hypot(x, y) < 6) return;
      if (!moved++) this.root.setPointerCapture(e.pointerId);
      down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size === 1) {
        this.yaw += x * 0.006;
        this.pitch = clamp(this.pitch + y * 0.005, 0.16, 1.45);
      } else {
        const [a, b] = [...down.values()],
          now = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (gap) this.zoom(Math.log(gap / now) / Math.log(TIMES));
        gap = now;
      }
      this.soon();
    });
    for (const name of ["pointerup", "pointercancel"])
      on(name, (e) => {
        down.delete(e.pointerId);
        gap = 0;
      });
    const wheel = (e) => {
      this.halt();
      // At the end of the zoom the wheel scrolls the page.
      if (!this.zoom(e.deltaY * 0.0012)) return;
      e.preventDefault();
      this.soon();
    };
    on("wheel", wheel, { passive: false });
  }
  /** Whether it changed anything. */
  zoom(by) {
    const z = clamp(this.z + by, -0.35, 2.05);
    if (z === this.z) return false;
    this.z = z;
    this.onLevel(clamp(Math.round(z), 0, 2));
    return true;
  }
  soon() {
    this.asked ||= requestAnimationFrame(() => {
      this.asked = 0;
      this.draw();
    });
  }
  halt() {
    cancelAnimationFrame(this.flying);
    this.flying = 0;
  }
  /** Moves the camera there: { z, yaw, pitch }. */
  fly(to, time = 1400) {
    this.halt();
    const { z, yaw, pitch } = this;
    if (this.still) {
      Object.assign(this, to);
      return this.draw();
    }
    const full = 2 * Math.PI,
      turn = ((((to.yaw - yaw) % full) + 1.5 * full) % full) - full / 2; // The short way around
    const start = performance.now();
    const step = (now) => {
      const part = clamp((now - start) / time, 0, 1),
        e = part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2;
      this.z = z + (to.z - z) * e;
      this.yaw = yaw + turn * e;
      this.pitch = pitch + (to.pitch - pitch) * e;
      this.flying = part < 1 ? requestAnimationFrame(step) : 0;
      this.draw();
    };
    this.flying = requestAnimationFrame(step);
  }

  /** The camera for this frame, and how large each level is in it. */
  aim() {
    const { W, H, px, yaw, pitch, z } = this;
    const [top, right, bottom, left] = this.pad().map((n) => n / px);
    const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
    const wide = W - left - right,
      high = H - top - bottom,
      away = 34;
    // Upright, the way may leave the picture at the sides a little.
    const unit = Math.min(wide / (high > wide ? 24 : 28), high / 19);
    this.scale = [TIMES ** -z, TIMES ** (1 - z), TIMES ** (2 - z)];
    // From the Sun to the middle of the galaxy
    const out = clamp((z - 1.1) / 0.9, 0, 1),
      middle = MIDDLE * this.scale[2] * out * out * (3 - 2 * out);
    this.camera = {
      unit,
      away,
      f: unit * away,
      cx: left + wide / 2,
      cy: top + high / 2,
      ahead: [-cp * cy, -sp, -cp * sy],
      right: [sy, 0, -cy],
      up: [-sp * cy, cp, -sp * sy],
      at: [middle + away * cp * cy, away * sp, away * cp * sy],
    };
  }
  /** A place on the screen: [x, y, size compared to the middle], or null behind the camera. */
  see([x, y, z]) {
    const { at, ahead, right, up, f, cx, cy, away } = this.camera;
    const a = x - at[0],
      b = y - at[1],
      c = z - at[2],
      far = a * ahead[0] + b * ahead[1] + c * ahead[2];
    if (far < 1) return null;
    return [cx + (f * (a * right[0] + c * right[2])) / far, cy - (f * (a * up[0] + b * up[1] + c * up[2])) / far, away / far];
  }
  dot(x, y, ink) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.W && y < this.H) this.buffer[y * this.W + x] = ink;
  }

  /** The galaxy's plane, row by row. Every row is one distance, so a pixel costs a few look-ups. */
  floor() {
    const { W, H, z, camera, ground } = this,
      { cloud, disc, warm } = space;
    const { at, ahead, right, up, f, cx, cy } = camera,
      large = this.scale[2];
    const shine = z >= 1 ? 0.16 + 0.84 * Math.min(1, (z - 1) / 0.8) : 0.03 + 0.13 * Math.max(0, z);
    // The clouds stay as fine at every zoom, because two sizes take turns.
    const step = Math.floor(z),
      mix = z - step,
      fineA = 28 / (3 * TIMES ** (step - z)),
      fineB = fineA / TIMES;
    const haze = 0.17 * 0.95 * (1 - clamp((z - 0.9) / 0.8, 0, 1));
    ground.fill(COOL[0]);
    const core = this.see([MIDDLE * large, 0, 0]),
      coreWide = core ? 1.05 * large * camera.unit * core[2] : 0,
      coreShine = 0.42 * clamp(z - 1, 0.35, 1);
    for (let y = 0; y < H; y += 2) {
      const v = cy - y,
        dy = f * ahead[1] + up[1] * v,
        t = -at[1] / dy,
        open = dy < 0 && t > 0;
      const fog = open ? 1 / (1 + ((t * f) / 95) ** 3) : 0;
      const X0 = at[0] + t * (f * ahead[0] + up[0] * v - right[0] * cx),
        Z0 = at[2] + t * (f * ahead[2] + up[2] * v - right[2] * cx),
        dX = t * right[0],
        dZ = t * right[2];
      for (let x = 0; x < W; x += 2) {
        let light = 0,
          heat = 0;
        if (open) {
          const X = X0 + dX * x,
            Z = Z0 + dZ * x;
          const u = ((X / large - MIDDLE) / WIDE + 0.5) * DISC,
            w = (Z / large / WIDE + 0.5) * DISC;
          if (u >= 0 && w >= 0 && u < DISC - 1 && w < DISC - 1) {
            const i = u | 0,
              j = w | 0,
              a = u - i,
              b = w - j,
              k = j * DISC + i;
            light = shine * ((disc[k] * (1 - a) + disc[k + 1] * a) * (1 - b) + (disc[k + DISC] * (1 - a) + disc[k + DISC + 1] * a) * b);
            heat = warm[k];
          }
          if (haze > 0) {
            const a = cloud[(((Z * fineA) & 255) << 8) | ((X * fineA) & 255)],
              b = cloud[(((Z * fineB + 90) & 255) << 8) | ((X * fineB + 40) & 255)];
            light += (a * (1 - mix) + b * mix) * haze;
          }
          light *= fog;
        }
        if (coreWide > 2) {
          const d = ((x - core[0]) / coreWide) ** 2 + ((y - core[1]) / (coreWide * 0.7)) ** 2;
          if (d < 6) {
            light += Math.exp(-d) * coreShine;
            heat = Math.max(heat, Math.exp(-d * 0.45));
          }
        }
        if (light < 0.012) continue;
        const level = Math.min(0.999, light) * 8,
          warmth = heat * 8;
        for (let n = 0; n < 4; n++) {
          const xx = x + (n & 1),
            yy = y + (n >> 1),
            grain = GRAIN[((yy & 3) << 2) | (xx & 3)];
          ground[yy * W + xx] = (warmth > 2.5 + grain * 3 ? WARM : COOL)[Math.min(8, (level + grain) | 0)];
        }
      }
    }
  }
  /** The stars that nobody flies to */
  dust() {
    const { z, tick } = this,
      { ahead, right, up, f, cx, cy } = this.camera;
    space.far.forEach(([a, b, c, color, blink], i) => {
      const far = a * ahead[0] + b * ahead[1] + c * ahead[2];
      if (far < 0.2) return;
      const x = cx + (f * 0.62 * (a * right[0] + c * right[2])) / far,
        y = cy - (f * 0.62 * (a * up[0] + b * up[1] + c * up[2])) / far;
      this.dot(x, y, (i * 7 + tick) % 61 === 0 && blink > 0.4 ? INK.white : INK[color]);
    });
    if (z > 1.85) return;
    // Like the clouds, two sizes take turns, so there are always some.
    const mix = z - Math.floor(z);
    for (const [scale, part] of [
      [TIMES ** -mix, 1 - mix],
      [TIMES ** (1 - mix), mix],
    ])
      space.loose.forEach(([x, y, zz, color, when], i) => {
        if (when > part * 1.6 || (z > 1.5 && i % 3)) return;
        const at = this.see([x * scale, y * scale, zz * scale]);
        if (!at || at[2] < 0.35) return;
        this.dot(at[0], at[1], INK[at[2] > 0.8 ? color : color === "white" ? "gray" : "slate"]);
        if (at[2] > 1.5 && color !== "slate") this.dot(at[0] + 1, at[1], INK[color]);
      });
  }

  ring(radius, ink, every) {
    if (radius > 60 || radius < 0.5) return;
    const count = Math.round((radius * this.camera.unit * 2 * Math.PI) / every);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI,
        at = this.see([radius * Math.cos(a), 0, radius * Math.sin(a)]);
      if (at) this.dot(at[0], at[1], ink);
    }
  }
  /** A way through places: red until `part` of it, and then in another color where `dash` says so. */
  line(places, part, ink, dash = (_, n) => n % 7 < 3, bold = false) {
    let last = null,
      n = 0;
    places.forEach((place, i) => {
      const at = this.see(place);
      const steps = at && last ? Math.max(1, Math.ceil(Math.max(Math.abs(at[0] - last[0]), Math.abs(at[1] - last[1])))) : 0;
      // More than that is a line right in front of the camera.
      if (steps < 900)
        for (let k = 1; k <= steps; k++, n++) {
          const x = last[0] + ((at[0] - last[0]) * k) / steps,
            y = last[1] + ((at[1] - last[1]) * k) / steps,
            t = (i - 1 + k / steps) / (places.length - 1);
          const flown = t <= part;
          if (!flown && !dash(t, n)) continue;
          this.dot(x, y, flown ? INK.red : ink);
          if (flown || bold) this.dot(x, y + 1, flown ? INK.red : ink);
          if (!flown) continue;
          this.dot(x + 1, y, INK.red);
          this.dot(x + 1, y + 1, INK.red);
        }
      last = at;
    });
  }
  /** The ship on its way between two places. It's as far as `part` says, but never on top of one of them. */
  shipOn(way, from, to, part) {
    const points = way.map((place) => this.see(place));
    if (points.includes(null)) return null;
    const beside = (id, end) => {
      const [, , width, height] = this.art[id],
        room = this.spots[id] ? (Math.max(width, height) * this.spots[id][2]) / 2 + 12 : 0;
      return ([x, y]) => Math.hypot(x - end[0], y - end[1]) > room;
    };
    let first = points.findIndex(beside(from, points[0])),
      last = points.findLastIndex(beside(to, points.at(-1)));
    if (first < 0 || last < first) first = last = points.length / 2;
    const at = first + (last - first) * part,
      i = Math.min(points.length - 2, Math.floor(at)),
      [a, b] = points.slice(i, i + 2);
    return { x: a[0] + (b[0] - a[0]) * (at - i), y: a[1] + (b[1] - a[1]) * (at - i), turn: Math.atan2(b[0] - a[0], a[1] - b[1]), part: at / (points.length - 1), burns: true };
  }
  /** All ways of the trip. Gives the ship. */
  ways() {
    const { z, scale, trip } = this;
    const home = (id) => mul(STAR_PLACES[id], scale[1]);
    if (z >= 1.75) return null;
    const first = curve([...STOP_IDS.map((id) => mul(STOP_PLACES[id], scale[0])), home("centauri")]);
    if (!trip.reached.includes("centauri")) {
      const leg = trip.reached.length - 1;
      const ship = this.shipOn(first.slice(leg * STEPS, (leg + 1) * STEPS + 1), trip.reached[leg], trip.next, trip.part);
      this.line(first, (leg + (ship?.part ?? 0)) / STOP_IDS.length, INK.gray);
      return ship;
    }
    this.line(first, 1);

    const stars = trip.reached.filter((id) => STAR_PLACES[id]),
      from = home(stars.at(-1));
    stars.slice(1).forEach((id, i) => this.line(arc(home(stars[i]), home(id)), 1));
    // Every dash is a week.
    const weeks = (count) => (t) => (t * count) % 1 > 0.35;
    let ship = null;
    if (trip.next) {
      const way = arc(from, home(trip.next));
      ship = this.shipOn(way, stars.at(-1), trip.next, trip.part);
      this.line(way, ship?.part ?? trip.part, INK.white, weeks(trip.weeks), true);
    } else {
      const at = this.see(from);
      ship = at && { x: at[0] - 5, y: at[1] - 22, turn: SHIP_TURN };
    }
    for (const star of trip.choice) this.line(arc(from, home(star.id)), -1, star.id === this.picked ? INK.white : INK.tint, weeks(star.weeks), true);
    return ship;
  }
  /** Lines from the stars down to the plane, so that heights can be read */
  heights() {
    for (const id in STAR_PLACES) {
      const [x, y, z] = mul(STAR_PLACES[id], this.scale[1]),
        top = this.see([x, y, z]),
        foot = this.see([x, 0, z]);
      if (!top || !foot) continue;
      const ink = this.knows(id) ? INK.sky : INK.navy,
        long = Math.abs(foot[1] - top[1]);
      for (let k = 0; k < long; k += 3) this.dot(top[0] + ((foot[0] - top[0]) * k) / long, top[1] + ((foot[1] - top[1]) * k) / long, ink);
      for (const k of [-2, -1, 0, 1, 2]) this.dot(foot[0] + k, foot[1], ink);
    }
  }
  /** The Sun, and on the galaxy's level only a mark for home */
  sun() {
    const at = this.see([0, 0, 0]);
    if (!at) return;
    if (this.z > 1.6) {
      for (let k = 0; k < 44; k++) this.dot(at[0] + 7 * Math.cos((k / 22) * Math.PI), at[1] + 7 * Math.sin((k / 22) * Math.PI), INK.white);
      for (let k = 0; k < 9; k++) this.dot(at[0] + (k % 3) - 1, at[1] + Math.floor(k / 3) - 1, INK.white);
      return;
    }
    const size = clamp(9 * this.scale[0] ** 0.5 * (this.camera.unit / 20), 1.5, 13),
      end = Math.ceil(size * 1.6);
    for (let y = -end; y <= end; y++)
      for (let x = -end; x <= end; x++) {
        const d = Math.hypot(x, y) / size;
        if (d < 1) this.dot(at[0] + x, at[1] + y, d < 0.7 ? INK.white : INK.rose);
        else if (d < 1.55 && (Math.round(at[0]) + x + Math.round(at[1]) + y) & 1) this.dot(at[0] + x, at[1] + y, INK.red);
      }
  }
  flame({ x, y, turn }) {
    for (let k = 13; k < 24 + (this.tick % 3) * 3; k++) {
      const side = (((k * 7 + this.tick * 5) % 3) - 1) * 0.8;
      this.dot(x - Math.sin(turn) * k + side, y + Math.cos(turn) * k, k < 18 ? INK.white : k < 23 ? INK.sky : INK.tint);
    }
  }

  /** Whether a place is part of the trip so far, or could be next. */
  knows(id) {
    const { reached, next, choice } = this.trip;
    return id in STOP_PLACES || id === "centauri" || id === next || reached.includes(id) || choice.some((star) => star.id === id);
  }
  /** Draws a frame. On a beat the camera is where it was, so the ground and the names stay. */
  draw(beat = false) {
    if (!this.trip || !this.buffer) return;
    if (!beat) {
      this.aim();
      this.floor();
    }
    const { z, scale, ctx } = this;
    this.arrange();
    this.buffer.set(this.ground);
    this.dust();
    if (z < 0.75) for (const id of RINGS) this.ring(FIRST[id][0] * scale[0], this.trip.reached.includes(id) ? INK.navy : INK.slate, 4);
    // 10, 25 and 50 light-years
    if (z > 0.55 && z < 1.6) for (const years of [10, 25, 50]) this.ring(spread(years) * scale[1], INK.navy, years === 10 ? 4 : 5);
    const ship = this.ways();
    if (z > 0.6 && z < 1.75) this.heights();
    this.sun();
    if (ship?.burns) this.flame(ship);
    ctx.putImageData(this.data, 0, 0);
    ctx.imageSmoothingEnabled = false;
    this.pictures();
    if (ship) this.ship(ship);
    this.corners();
    if (!beat) this.names(ship);
  }

  /** Where the stops and stars are, and how large their pictures get */
  arrange() {
    const { z, scale, camera } = this,
      fit = clamp(camera.unit / 19, 0.62, 1.25);
    this.spots = {};
    this.order = [];
    const add = (id, place, size) => {
      const at = size > 0 && this.see(place);
      if (!at || size * at[2] <= 0.3) return;
      // Only sizes that keep the pixels even
      const much = [0.5, 0.75, 1, 1.25, 1.5, 2, 3].reduce((a, b) => (Math.abs(b - size * at[2]) < Math.abs(a - size * at[2]) ? b : a));
      this.spots[id] = [at[0], at[1], much];
      this.order.push([id, at[2]]);
    };
    if (z < 0.75) for (const id of STOP_IDS) add(id, mul(STOP_PLACES[id], scale[0]), scale[0] ** 0.8 * fit);
    if (z <= 1.7)
      for (const id in STAR_PLACES) {
        const known = this.knows(id) || id === this.picked;
        if (id === "centauri") add(id, mul(STAR_PLACES[id], scale[1]), 0.9 * clamp(fit, 0.9, 1.1));
        else if (z >= 0.35) add(id, mul(STAR_PLACES[id], scale[1]), (known ? 1.05 : 0.6) * Math.min(1, (z - 0.2) / 0.6));
      }
    this.order.sort((a, b) => a[1] - b[1]);
  }
  /** The far ones first */
  pictures() {
    const { ctx, image } = this;
    if (!image.naturalWidth) return;
    for (const [id] of this.order) {
      const [left, top, width, height] = this.art[id],
        [x, y, much] = this.spots[id];
      ctx.globalAlpha = this.knows(id) || id === this.picked ? 1 : 0.62;
      ctx.drawImage(image, left, top, width, height, Math.round(x - (width * much) / 2), Math.round(y - (height * much) / 2), Math.round(width * much), Math.round(height * much));
    }
    ctx.globalAlpha = 1;
  }
  /** The ship with a black edge, so it stands out from its way */
  ship({ x, y, turn }) {
    const { ctx, image } = this;
    if (!image.naturalWidth) return;
    const [left, top, width, height] = this.art[this.trip.ship];
    if (this.shade?.of !== this.trip.ship) {
      const canvas = Object.assign(document.createElement("canvas"), { width, height }),
        shade = canvas.getContext("2d");
      shade.drawImage(image, left, top, width, height, 0, 0, width, height);
      shade.globalCompositeOperation = "source-in";
      shade.fillRect(0, 0, width, height);
      this.shade = { of: this.trip.ship, canvas };
    }
    const angle = Math.round((turn - SHIP_TURN) / (Math.PI / 12)) * (Math.PI / 12);
    for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [0, 0]]) {
      ctx.save();
      ctx.translate(Math.round(x) + a, Math.round(y) + b);
      ctx.rotate(angle);
      if (a || b) ctx.drawImage(this.shade.canvas, -width / 2, -height / 2);
      else ctx.drawImage(image, left, top, width, height, -width / 2, -height / 2, width, height);
      ctx.restore();
    }
  }
  corners() {
    const spot = this.spots[this.picked];
    if (!spot) return;
    const [, , width, height] = this.art[this.picked],
      [x, y] = spot.map(Math.round),
      far = Math.round((Math.max(width, height) * spot[2]) / 2) + 4;
    this.ctx.fillStyle = "#fff";
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        this.ctx.fillRect(a < 0 ? x - far : x + far - 4, y + b * far, 5, 1);
        this.ctx.fillRect(x + a * far, b < 0 ? y - far : y + far - 4, 1, 5);
      }
  }

  /** Puts the buttons on their places. The important names go first, and one that would cover
   * another isn't shown. */
  names(ship) {
    const { px, W, H, z } = this,
      sun = this.see([0, 0, 0]),
      taken = [];
    if (ship) taken.push([ship.x - 11, ship.y - 11, 22, 22]);
    if (sun && z < 0.6) taken.push([sun[0] - 12, sun[1] - 12, 24, 24]);
    // Nor may one be on the picture of a place that matters now.
    for (const { id, rank } of this.labels)
      if (rank < 3 && this.spots[id]) {
        const [x, y, much] = this.spots[id],
          [width, height] = this.art[id].slice(2).map((n) => n * much);
        taken.push([x - width / 2, y - height / 2, width, height]);
      }
    for (const { el, id, text, quiet, width: wide, height: high } of this.labels) {
      const at = id !== "home" ? this.spots[id] : z > 1.6 && sun ? [sun[0], sun[1], 1] : null;
      if (!at || at[0] < 4 || at[1] < 4 || at[0] > W - 4 || at[1] > H - 4) {
        el.style.visibility = text.style.visibility = "hidden";
        continue;
      }
      const [x, y, much] = at,
        [width, height] = id === "home" ? [16, 16] : this.art[id].slice(2).map((n) => n * much);
      // Large enough for a finger
      const half = Math.max(22, (Math.max(width, height) * px) / 2);
      el.style.visibility = "visible";
      el.style.width = el.style.height = half * 2 + "px";
      el.style.transform = `translate(${Math.round(x * px - half)}px, ${Math.round(y * px - half)}px)`;
      const gap = height / 2 + 3;
      const free =
        !quiet &&
        [
          [x - wide / 2, y + gap],
          [x - wide / 2, y - gap - high],
          [x + width / 2 + 5, y - high / 2],
          [x - width / 2 - 5 - wide, y - high / 2],
        ].find(
          ([a, b]) =>
            a > 2 && b > 2 && a + wide < W - 2 && b + high < H - 2 && !taken.some(([left, top, w, h]) => a < left + w + 3 && left < a + wide + 3 && b < top + h + 2 && top < b + high + 2),
        );
      text.style.visibility = free ? "visible" : "hidden";
      if (!free) continue;
      text.style.transform = `translate(${Math.round((free[0] - x) * px + half)}px, ${Math.round((free[1] - y) * px + half)}px)`;
      taken.push([...free, wide, high]);
    }
  }
}
