// The drawings: sheets for everything small, and two pictures of each ship. In the
// second one the flames are different, and they take turns.
import React, { useLayoutEffect, useMemo, useRef } from "react";
import crew from "./art/crew.png";
import patches from "./art/expeditions.png";
import findNames from "./art/finds.json";
import finds from "./art/finds.png";
import haulerForms from "./art/forms-hauler.png";
import planeForms from "./art/forms-plane.png";
import ringForms from "./art/forms-ring.png";
import rocketForms from "./art/forms-rocket.png";
import grounds from "./art/grounds.png";
import haulerA from "./art/hauler-a.png";
import haulerB from "./art/hauler-b.png";
import haulerLevels from "./art/levels-hauler.png";
import bases from "./art/outposts.png";
import planeLevels from "./art/levels-plane.png";
import ringLevels from "./art/levels-ring.png";
import rocketLevels from "./art/levels-rocket.png";
import planeA from "./art/plane-a.png";
import planeB from "./art/plane-b.png";
import works from "./art/projects.png";
import rows from "./art/projects.json";
import ringA from "./art/ring-a.png";
import ringB from "./art/ring-b.png";
import rocketA from "./art/rocket-a.png";
import rocketB from "./art/rocket-b.png";
import salvage from "./art/salvage.png";
import sheet from "./art/sheet.png";
import skyline from "./art/skyline.png";
import starNames from "./art/stars.json";
import stars from "./art/stars.png";
import lands from "./art/worklands.png";
import machines from "./art/works.png";
import { EDGES, EXPEDITIONS } from "./expeditions.mjs";
import { SIZES, WORLDS } from "./outposts.mjs";
import { painter } from "./paint.mjs";
import { COMPLETE, PROJECTS } from "./projects.mjs";
import { STEPS } from "./refits.mjs";
import { SALVAGE } from "./salvage.mjs";
import { finish, recolor } from "./shape.mjs";
import { WORKS } from "./works.mjs";

const SHEET = [780, 826];
/** [left, top, width, height] on the sheet, and for an animation the number of frames
 * and how far apart they are. */
const DRAWINGS = {
  fuel: [568, 618, 32, 32],
  alloy: [466, 618, 32, 32],
  crystal: [500, 618, 32, 32],
  engine: [636, 618, 32, 32],
  tanks: [0, 668, 32, 32],
  power: [704, 618, 32, 32],
  habitat: [670, 618, 32, 32],
  shield: [738, 618, 32, 32],
  comms: [602, 618, 32, 32],
  crate: [182, 618, 40, 40],
  waving: [664, 560, 48, 56],
  cheering: [0, 560, 48, 56],
  repairing: [564, 560, 48, 56],
  pedaling: [100, 560, 56, 56, 8, 58],
  plane: [164, 668, 28, 28],
  rocket: [194, 668, 28, 28],
  hauler: [224, 668, 28, 28],
  ring: [254, 668, 28, 28],
  earth: [152, 276, 108, 108],
  moon: [578, 388, 84, 84],
  mars: [470, 276, 96, 96],
  belt: [592, 486, 150, 70],
  jupiter: [162, 0, 128, 128],
  saturn: [568, 276, 160, 96],
  neptune: [368, 276, 100, 100],
  centauri: [0, 276, 150, 110],
  uranus: [0, 702, 104, 124],
  pluto: [106, 702, 76, 76],
  voyager: [184, 702, 132, 104],
  oort: [318, 702, 156, 104],
  "patch-launch": [74, 486, 72, 72],
  "patch-ramp": [148, 486, 72, 72],
  "patch-moon": [370, 486, 72, 72],
  "patch-rest": [444, 486, 72, 72],
  "patch-mars": [296, 486, 72, 72],
  "patch-hours": [222, 486, 72, 72],
  "patch-saturn": [518, 486, 72, 72],
  "patch-centauri": [0, 486, 72, 72],
  build: [224, 618, 40, 40, 6, 40],
  pickup: [34, 668, 32, 32, 4, 32],
  levelup: [0, 388, 96, 96, 6, 96],
};

/** The stars of the voyages have a sheet of their own, 8 in a row: "star-sirius". */
const [STAR, ACROSS] = [96, 8];
const STAR_SHEET = [STAR * ACROSS, STAR * Math.ceil(starNames.length / ACROSS)];
starNames.forEach((id, i) => (DRAWINGS["star-" + id] = [(i % ACROSS) * STAR, Math.floor(i / ACROSS) * STAR, STAR, STAR]));

/** `size` is how many CSS pixels one pixel of the drawing gets. */
export function Art({ name, size = 1, label, className = "", style }) {
  const [left, top, width, height, frames, step] = DRAWINGS[name];
  const [image, [wide, high]] = name.startsWith("star-") ? [stars, STAR_SHEET] : [sheet, SHEET];
  return (
    <span
      className={"sp-art " + (frames ? "sp-frames " : "") + className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        width: width * size,
        height: height * size,
        backgroundImage: `url(${image})`,
        backgroundSize: `${wide * size}px ${high * size}px`,
        backgroundPosition: `${-left * size}px ${-top * size}px`,
        ...(frames && {
          "--from": -left * size + "px",
          "--to": -(left + step * frames) * size + "px",
          "--top": -top * size + "px",
          animationTimingFunction: `steps(${frames})`,
        }),
        ...style,
      }}
    />
  );
}

/** A find of the atlas. They have a sheet of their own, 13 in a row. */
export function Find({ id, size = 1, className = "" }) {
  const [side, across, i] = [48 * size, 13, findNames.indexOf(id)];
  return (
    <span
      className={"sp-art " + className}
      aria-hidden
      style={{
        width: side,
        height: side,
        backgroundImage: `url(${finds})`,
        backgroundSize: `${side * across}px auto`,
        backgroundPosition: `${-(i % across) * side}px ${-Math.floor(i / across) * side}px`,
      }}
    />
  );
}

/** The patch of an expedition, by its month from 0 on. Its edge changes with the `years`. */
export function Expedition({ index, years = 1, size = 1 }) {
  const side = 72 * size;
  const edge = Math.min(EDGES, Math.max(1, years)) - 1;
  return (
    <span
      className="sp-art"
      aria-hidden
      style={{
        width: side,
        height: side,
        backgroundImage: `url(${patches})`,
        backgroundSize: `${side * EXPEDITIONS.length}px auto`,
        backgroundPosition: `${-index * side}px ${-edge * side}px`,
      }}
    />
  );
}

/** One of the crew (crew.mjs), by their place there. There is a suit for every rank, and
 * rank 0 is only an outline. */
export function Face({ index, rank, size = 1 }) {
  const side = 72 * size;
  return (
    <span
      className="sp-art"
      aria-hidden
      style={{
        width: side,
        height: side,
        backgroundImage: `url(${crew})`,
        backgroundSize: `${side * 8}px auto`,
        backgroundPosition: `${-rank * side}px ${-index * side}px`,
      }}
    />
  );
}
/** What the crew brought back (salvage.mjs). */
export function Salvage({ index, size = 1, className = "" }) {
  const side = 64 * size;
  return (
    <span
      className={"sp-art " + className}
      aria-hidden
      style={{ width: side, height: side, backgroundImage: `url(${salvage})`, backgroundSize: `${side * SALVAGE.length}px ${side}px`, backgroundPosition: `${-index * side}px 0` }}
    />
  );
}

/** One of the five buildings of a colony, in one of three styles that take turns. */
export function Building({ number, building, size = 1, className = "", style, children }) {
  const [wide, high] = [48 * size, 64 * size];
  return (
    <span
      className={"sp-art " + className}
      aria-hidden
      style={{
        width: wide,
        height: high,
        backgroundImage: `url(${bases})`,
        backgroundSize: `${wide * 5}px ${high * 3}px`,
        backgroundPosition: `${-building * wide}px ${-(number % 3) * high}px`,
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/** A colony with its star, and the town behind its buildings, which grows with it. The style
 * of the buildings follows from its number, so that two in a row never look alike. The rest is as
 * for an outpost below. */
export function ColonyArt({ place: { id, name, number, world, levels, size: grown }, on, spark, size }) {
  return (
    <span className={"sp-outpost sp-works" + (on ? "" : " sp-off")} role="img" aria-label={`The colony at ${name}`}>
      <StarView {...{ id, world, size }} />
      {/* The tallest are in the back, and the golden towers and the station before all. */}
      {[7, 5, 4, 3, 2, 1, 8, 6].filter((n) => n <= grown).map((n) => (
        <Strip key={n} picture={skyline} high={104} i={n - 1} of={SIZES.length - 1} size={size} />
      ))}
      {levels.map((level, i) => (
        <Building
          key={i}
          number={number}
          building={i}
          size={size}
          className={"sp-building" + (level ? "" : " sp-plan")}
          style={{ marginLeft: ((i - 2) * 34 - 24) * size, bottom: [9, 10, 7, 10, 8][i] * size }}
        >
          {on && level > 0 && i < 3 && <Art name="crate" size={size * 0.3} className="sp-made" style={{ animationDelay: `${-1.3 * i}s` }} />}
          {spark?.machine === i && <Art key={spark.level} name={spark.up ? "levelup" : "build"} size={size * (spark.up ? 0.5 : 1)} />}
        </Building>
      ))}
    </span>
  );
}
/** A machine of an outpost that works (works.mjs): a row for each place on their sheet. */
export function Machine({ place, machine, size = 1, className = "", style, children }) {
  const [wide, high] = [48 * size, 64 * size];
  return (
    <span
      className={"sp-art " + className}
      aria-hidden
      style={{
        width: wide,
        height: high,
        backgroundImage: `url(${machines})`,
        backgroundSize: `${wide * 3}px auto`,
        backgroundPosition: `${-machine * wide}px ${-place * high}px`,
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/** What is in the sky over a colony, and the ground of its world. */
const StarView = ({ id, world, size }) => (
  <>
    <Art name={id === "centauri" ? id : "star-" + id} size={id === "centauri" ? 0.75 * size : size} className="sp-above" />
    <Strip picture={grounds} high={84} i={world} of={WORLDS.length} size={size} />
  </>
);
/** One of the wide pictures below each other. */
const Strip = ({ picture, high, i, of, size }) => (
  <span
    className="sp-art"
    style={{ height: high * size, backgroundImage: `url(${picture})`, backgroundSize: `${360 * size}px ${high * of * size}px`, backgroundPosition: `50% ${-i * high * size}px` }}
  />
);

/** What is in the sky over an outpost, if it isn't the place itself: from the Moon one sees Earth. */
const ABOVE = { moon: "earth", mars: "phobos", pluto: "charon" };

function PlaceView({ id, index, size }) {
  const above = ABOVE[id] ?? id;
  return (
    <>
      {DRAWINGS[above] ? <Art name={above} size={size / 2} className="sp-above" /> : <Find id={above} size={size} className="sp-above" />}
      <span
        className="sp-art"
        style={{
          height: 84 * size,
          backgroundImage: `url(${lands})`,
          backgroundSize: `${720 * size}px auto`,
          backgroundPosition: `calc(50% + ${180 * size}px) ${-index * 84 * size}px`,
        }}
      />
    </>
  );
}

/** An outpost with its machines, those that aren't built yet as an outline. While it has
 * power, crates come out of those that make cargo. `spark` is the machine that was just
 * built. WORK_SIZE is what has to be seen of it. */
export const WORK_SIZE = [190, 104];
export function WorkArt({ place: { id, name, index, levels }, on, spark, size }) {
  return (
    <span className={"sp-outpost sp-works" + (on ? "" : " sp-off")} role="img" aria-label={`The outpost at ${name}`}>
      <PlaceView {...{ id, index, size }} />
      {levels.map((level, i) => (
        <Machine
          key={i}
          place={index}
          machine={i}
          size={size}
          className={"sp-building" + (level ? "" : " sp-plan")}
          style={{ marginLeft: ((i - 1) * 62 - 24) * size, bottom: 9 * size }}
        >
          {on && level > 0 && i < 2 && <Art name="crate" size={size * 0.3} className="sp-made" style={{ animationDelay: `${-1.7 * i}s` }} />}
          {spark?.machine === i && <Art key={spark.level} name={spark.up ? "levelup" : "build"} size={size * (spark.up ? 0.5 : 1)} />}
        </Machine>
      ))}
    </span>
  );
}

/** The landscape of a kind of world. */
export const World = ({ index }) => (
  <span className="sp-outpost sp-world" aria-hidden>
    <Strip picture={grounds} high={84} i={index} of={WORLDS.length} size={1} />
  </span>
);

/** A project by itself, with the levels that it has. `part` is how much of the next one stands. */
export const PROJECT_SIZE = [180, 100];
export function Project({ index, level, part, size = 1, className = "", style, children }) {
  const [wide, high] = PROJECT_SIZE.map((n) => n * size);
  const layer = (n, more) => (
    <span
      key={n + (more ? "+" : "")}
      className="sp-art"
      style={{ width: wide, height: high, backgroundImage: `url(${works})`, backgroundSize: `${wide * PROJECTS.length}px ${high * COMPLETE}px`, backgroundPosition: `${-index * wide}px ${-n * high}px`, ...more }}
    />
  );
  const drawn = Math.min(level, COMPLETE);
  const [top, bottom] = rows[index][Math.min(drawn, COMPLETE - 1)];
  return (
    <span className={"sp-project " + className} aria-hidden style={{ width: wide, height: high, ...style }}>
      {Array.from({ length: drawn }, (_, n) => layer(n))}
      {/* The next level is a plan, and the rides fill it from below. */}
      {level < COMPLETE && layer(level, { opacity: 0.22, filter: "grayscale(1)" })}
      {level < COMPLETE && part > 0 && layer(level, { clipPath: `inset(${Math.round(bottom - part * (bottom - top)) * size}px 0 0)` })}
      {Array.from({ length: Math.max(0, level - COMPLETE) }, (_, n) => (
        <i key={n} className="sp-flag" style={{ left: (62 + n * 13) * size, "--dot": size + "px" }} />
      ))}
      {children}
    </span>
  );
}
/** A project where it stands: at an outpost, or at a colony with its number. */
export function ProjectArt({ project: { index, name, level, site, running }, size, spark }) {
  return (
    <span className="sp-outpost sp-works" role="img" aria-label={name}>
      {site.number === undefined ? <PlaceView id={site.id} index={WORKS.findIndex(({ id }) => id === site.id)} size={size} /> : <StarView {...site} size={size} />}
      <Project index={index} level={level} part={running?.part} size={size} className="sp-building" style={{ marginLeft: -90 * size, bottom: 4 * size }}>
        {running && <Art name="repairing" size={size * 0.5} className="sp-builder" />}
        {spark && <Art key={spark} name="levelup" size={size * 0.7} className="sp-spark" />}
      </Project>
    </span>
  );
}

export const artSize = (name) => DRAWINGS[name].slice(2, 4);

const SHIPS = {
  plane: [planeA, planeB, planeLevels],
  rocket: [rocketA, rocketB, rocketLevels],
  hauler: [haulerA, haulerB, haulerLevels],
  ring: [ringA, ringB, ringLevels],
};
/** After a refit: a column for each step of each path, and the rows are the ship, its other
 * flames, and which part each pixel belongs to. */
const FORMS = { plane: planeForms, rocket: rocketForms, hauler: haulerForms, ring: ringForms };
/** The size of one picture of a ship. There are 8 in a row, one for every set of parts. */
export const SHIP_SIZE = [206, 252];

const images = {};
/** Calls `then` with the picture, at once if it's there already. */
function withImage(url, then) {
  const image = (images[url] ??= Object.assign(new Image(), { src: url }));
  if (image.complete && image.naturalWidth) then(image);
  else image.addEventListener("load", () => then(image), { once: true });
}

/** One picture of a ship in the rider's own colors. `place` is where it is on its sheet. */
function Painted({ image, place: [x, y], paint, className }) {
  const canvas = useRef(null);
  const [width, height] = SHIP_SIZE;
  useLayoutEffect(() => {
    let wanted = true;
    withImage(image, (sheet) => {
      if (!wanted) return;
      const brush = canvas.current.getContext("2d", { willReadFrequently: true });
      brush.clearRect(0, 0, width, height);
      brush.drawImage(sheet, -x * width, -y * height);
      const picture = brush.getImageData(0, 0, width, height);
      recolor(picture.data, width, paint);
      brush.putImageData(picture, 0, 0);
    });
    return () => (wanted = false);
  }, [image, x, y, paint]);
  return <canvas ref={canvas} width={width} height={height} className={"sp-layer " + className} />;
}

/** Draws a refitted ship. `form` is its path and step, and `flames` 0 or 1. */
function shape(brush, sheet, ship, { path, step }, flames, levels, look, only) {
  const [width, height] = SHIP_SIZE;
  const row = (y) => {
    brush.clearRect(0, 0, width, height);
    brush.drawImage(sheet, -(path * STEPS + step - 1) * width, -y * height);
    return brush.getImageData(0, 0, width, height);
  };
  const parts = row(2);
  const picture = row(flames);
  const [paint, trim] = [false, true].map((trimOnly) => look && painter(look, ship, trimOnly));
  finish(picture.data, parts.data, width, { levels, paint, trim, only });
  brush.putImageData(picture, 0, 0);
}
function Shape({ ship, form: { path, step }, flames = 0, levels, look, only = null, className = "" }) {
  const canvas = useRef(null);
  const all = levels.join();
  useLayoutEffect(() => {
    let wanted = true;
    withImage(FORMS[ship], (sheet) => {
      if (wanted) shape(canvas.current.getContext("2d", { willReadFrequently: true }), sheet, ship, { path, step }, flames, levels, look, only);
    });
    return () => (wanted = false);
  }, [ship, path, step, flames, all, look, only]);
  return <canvas ref={canvas} width={SHIP_SIZE[0]} height={SHIP_SIZE[1]} className={className} />;
}
/** A small picture of a shape, for the steps of a path. */
export const Small = ({ ship, form, levels, look }) => <Shape {...{ ship, form, levels, look }} className="sp-small" />;

// ---------------------------------------------------------- On a canvas --
// The same drawings, for the picture of the flight report (Report.jsx).

const loaded = (url) => new Promise((done) => withImage(url, done));

/** Draws a part of a sheet: where it is there, and where it goes. */
async function stamp(brush, url, [left, top, width, height], x, y, size) {
  const image = await loaded(url);
  brush.imageSmoothingEnabled = false;
  brush.drawImage(image, left, top, width, height, x, y, width * size, height * size);
}
export const drawArt = (brush, name, x, y, size) =>
  stamp(brush, name.startsWith("star-") ? stars : sheet, DRAWINGS[name].slice(0, 4), x, y, size);
export function drawFind(brush, id, x, y, size) {
  const i = findNames.indexOf(id);
  return stamp(brush, finds, [(i % 13) * 48, Math.floor(i / 13) * 48, 48, 48], x, y, size);
}
export const drawExpedition = (brush, { index, years }, x, y, size) =>
  stamp(brush, patches, [index * 72, (Math.min(EDGES, years) - 1) * 72, 72, 72], x, y, size);

/** A ship with its parts and their levels, painted like the one on the Ship page. */
export async function drawShip(brush, { id, built, levels, form }, look, x, y, size) {
  const [width, height] = SHIP_SIZE;
  if (form) {
    const own = Object.assign(document.createElement("canvas"), { width, height });
    shape(own.getContext("2d", { willReadFrequently: true }), await loaded(FORMS[id]), id, form, 0, levels, look);
    brush.imageSmoothingEnabled = false;
    brush.drawImage(own, x, y, width * size, height * size);
    return;
  }
  const [still, , higher] = SHIPS[id];
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const own = canvas.getContext("2d", { willReadFrequently: true });
  const layer = async (url, across, down, paint) => {
    const image = await loaded(url);
    own.clearRect(0, 0, width, height);
    own.drawImage(image, -across * width, -down * height);
    if (paint) {
      const picture = own.getImageData(0, 0, width, height);
      recolor(picture.data, width, paint);
      own.putImageData(picture, 0, 0);
    }
    brush.imageSmoothingEnabled = false;
    brush.drawImage(canvas, x, y, width * size, height * size);
  };
  await layer(still, built % 8, Math.floor(built / 8), painter(look, id));
  if (built !== 63) return;
  for (const [part, level] of levels.entries()) if (level > 1) await layer(higher, part, level - 2, painter(look, id, level > 2));
}

/** A sample of a paint, 22 by 22 pixels: a piece of hull with some trim, or a flame. */
export function Sample({ kind, look, size = 2 }) {
  const canvas = useRef(null);
  const side = 22;
  useLayoutEffect(() => {
    const brush = canvas.current.getContext("2d");
    const picture = brush.createImageData(side, side);
    const { data } = picture;
    const standard = look.flame.id === "flame";
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        let color = null;
        if (kind === "flame") {
          // Wide at the top, and a point at the bottom.
          const off = Math.abs(x - 10.5) / (9 * Math.min(1, (22 - y) / 14));
          const step = Math.floor(off * 2.2 + y / 11);
          // The standard ones are red on some ships and blue on others.
          const colors = standard && x > 10 ? FLAME_BLUE : FLAME_RED;
          if (off < 1) color = colors[Math.min(3, step)];
        } else {
          const light = y > 18 || x > 18 ? 185 : 255;
          color = kind === "color" && x + y > 27 ? [light, (light * 92) / 255, (light * 82) / 255] : [light, light, light];
        }
        if (color) data.set([...color, 255], (y * side + x) * 4);
      }
    const paint = painter(look, "swatch");
    if (paint) recolor(data, side, paint);
    brush.putImageData(picture, 0, 0);
  }, [kind, look]);
  return <canvas ref={canvas} width={side} height={side} className="sp-sample" aria-hidden style={{ width: side * size, height: side * size }} />;
}
// The marked colors of art/flames.py.
const FLAME_RED = [[255, 255, 254], [250, 140, 134], [246, 65, 54], [135, 7, 1]];
const FLAME_BLUE = [[255, 255, 254], [96, 154, 247], [40, 139, 254], [11, 61, 144]];

/** A ship with the parts in `built`. `ghost` shows it with these parts, on and off. A
 * ship with all six also shows the `levels` of its parts, and `ghostUp` is the part that
 * is shown one level higher, on and off. `look` is its paint (paint.mjs), and `form` its shape
 * after a refit. */
export function ShipArt({ ship, built, ghost, levels, ghostUp, look, form, size, label }) {
  const [width, height] = SHIP_SIZE;
  const [paint, trim] = useMemo(() => [false, true].map((trimOnly) => look && painter(look, ship, trimOnly)), [look, ship]);
  const picture = (image, [across, down], [x, y], className, key, brush = paint) =>
    brush ? (
      <Painted key={key} image={image} place={[x, y]} paint={brush} className={className} />
    ) : (
      <span
        key={key}
        className={"sp-art sp-layer " + className}
        style={{
          backgroundImage: `url(${image})`,
          backgroundSize: `${width * across * size}px ${height * down * size}px`,
          backgroundPosition: `${-x * width * size}px ${-y * height * size}px`,
        }}
      />
    );
  const layer = (image, parts, className) => picture(image, [8, 8], [parts % 8, Math.floor(parts / 8)], className);
  const [still, flame, higher] = SHIPS[ship];
  // A column for each part, and rows for the levels 2 to 5. From 3 on they have a color of their own.
  const upgrade = (part, level, className) =>
    level > 1 && picture(higher, [6, 4], [part, level - 2], className, part + className, level > 2 ? trim : paint);
  if (form)
    return (
      <span className="sp-ship" role="img" aria-label={label} style={{ width: width * size, height: height * size }}>
        <Shape {...{ ship, form, levels, look }} className="sp-layer" />
        <Shape {...{ ship, form, levels, look }} flames={1} className="sp-layer sp-flame" />
        {ghostUp != null && <Shape {...{ ship, form, look }} levels={levels.with(ghostUp, levels[ghostUp] + 1)} only={ghostUp} className="sp-layer sp-ghost" />}
      </span>
    );
  return (
    <span className="sp-ship" role="img" aria-label={label} style={{ width: width * size, height: height * size }}>
      {layer(still, built, "")}
      {layer(flame, built, "sp-flame")}
      {ghost != null && layer(still, ghost, "sp-ghost")}
      {built === 63 && levels?.map((level, part) => upgrade(part, level, ""))}
      {ghostUp != null && upgrade(ghostUp, levels[ghostUp] + 1, "sp-ghost")}
    </span>
  );
}

/** A bar of small blocks. */
export function Blocks({ part, of = 20, tone = "fuel", label }) {
  const full = Math.min(of, Math.max(part > 0 ? 1 : 0, Math.floor(part * of + 1e-9)));
  return (
    <span className={"sp-blocks sp-" + tone} role={label ? "img" : undefined} aria-label={label}>
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < full ? "sp-full" : ""} />
      ))}
    </span>
  );
}

export const count = (n) => Math.round(n).toLocaleString("en-US");
