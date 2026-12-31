// The flight report: a year on one picture, to keep or to share. report.mjs has its numbers.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useBack } from "../back.mjs";
import { android, haptic } from "../platform.mjs";
import { artSize, count, drawArt, drawExpedition, drawFind, drawShip, SHIP_SIZE } from "./Art.jsx";
import { useLook } from "./Paint.jsx";
import { firstYear, report, years } from "./report.mjs";
import { the } from "./Ship.jsx";

/** The shape that other apps show whole. */
const [WIDE, HIGH] = [1080, 1350];
const EDGE = 64;
const FULL = WIDE - 2 * EDGE;
const [WHITE, SOFT, DIM, LINE, BLUE] = ["#ffffff", "#d1d1d1", "#959599", "#2e2e32", "#288bff"];
const MONTHS = "JFMAMJJASOND";

const way = ({ from, to, next }) => (from.id !== to.id ? `${from.name} → ${to.name}` : next ? `On the way to ${the(next)}` : `At ${the(to)}`);

/** Stars down to this height, but none beside the title, where they'd look like dots of the text. */
function sky(brush, seed, bottom) {
  let n = seed;
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 130; i++) {
    brush.fillStyle = [WHITE, SOFT, "#609af6", "#68686c"][Math.floor(random() * 4)];
    brush.globalAlpha = 0.3 + 0.6 * random();
    const size = random() < 0.12 ? 6 : 3;
    const [x, y] = [Math.floor(random() * 360) * 3, Math.floor((random() * bottom) / 3) * 3];
    if (y > 330 || (x > 560 && !(x > 860 && y < 130))) brush.fillRect(x, y, size, size);
  }
  brush.globalAlpha = 1;
}

/** Draws from the bottom up. What the year doesn't have leaves its room to the ship. */
async function draw(data, look) {
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDE, height: HIGH });
  const brush = canvas.getContext("2d");
  await Promise.all(["200px 'Jersey 10'", "600 40px Inter", "30px 'Public Sans'"].map((font) => document.fonts.load(font)));
  const write = (text, x, y, font, color = WHITE, align = "left") => {
    Object.assign(brush, { font, fillStyle: color, textAlign: align });
    brush.fillText(text, x, y);
  };
  brush.fillStyle = "#000";
  brush.fillRect(0, 0, WIDE, HIGH);

  let y = HIGH - EDGE;
  const badges = [...data.expeditions, ...data.patches];
  if (badges.length) {
    y -= 72;
    for (const [i, one] of badges.entries()) {
      const x = EDGE + i * 80;
      if (one.years) await drawExpedition(brush, one, x, y, 1);
      else await drawArt(brush, "patch-" + one.id, x, y, 1);
    }
    y -= 20;
  }
  if (data.finds.length) {
    y -= 48;
    // The newest ones, if the row is full.
    const row = data.finds.slice(-17);
    for (const [i, { id }] of row.entries()) await drawFind(brush, id, EDGE + i * 56.5, y, 1);
    y -= 28;
  }

  // The hours of every week.
  const most = Math.max(...data.weeks);
  const step = FULL / data.weeks.length;
  y -= 6;
  for (let month = 0; month < 12; month++) {
    const day = (new Date(data.year, month, 1, 12) - new Date(data.year, 0, 1, 12)) / 86400000;
    write(MONTHS[month], EDGE + (day / 7) * step, y, "24px 'Public Sans'", DIM);
  }
  y -= 34;
  const tall = 104;
  data.weeks.forEach((hours, i) => {
    const x = Math.round(EDGE + i * step);
    const high = hours ? Math.max(4, Math.round((hours / most) * tall)) : 3;
    brush.fillStyle = hours ? BLUE : LINE;
    brush.fillRect(x, y - high, 13, high);
  });
  const best = data.weeks.indexOf(most);
  const label = `${+most.toFixed(1)} h`;
  write(label, Math.min(WIDE - EDGE - 60, Math.max(EDGE, EDGE + best * step - 16)), y - tall - 12, "24px 'Public Sans'", SOFT);
  y -= tall + 76;

  [
    [data.rides, data.rides === 1 ? "workout" : "workouts"],
    [data.hours, Math.round(data.hours) === 1 ? "hour" : "hours"],
    [data.built, "built"],
    [data.finds.length, "found"],
  ]
    .filter(([number]) => number)
    .forEach(([number, name], i) => {
      write(count(number), EDGE + (i * FULL) / 4, y - 36, "116px 'Jersey 10'");
      write(name, EDGE + (i * FULL) / 4 + 2, y, "600 30px Inter", SOFT);
    });
  y -= 150;
  sky(brush, data.year, y);

  // The place and the ship share what is left.
  const there = data.to.at === 0 && data.next ? data.next : data.to;
  const art = there.weeks ? "star-" + there.id : there.id;
  const [wide, high] = artSize(art);
  const size = Math.max(2, Math.floor(400 / wide));
  await drawArt(brush, art, 24, y - high * size - 10, size);
  const [shipWide, shipHigh] = SHIP_SIZE;
  await drawShip(brush, data.ship, look, WIDE - shipWide * 3 - 30, Math.max(40, (y - shipHigh * 3) / 2 + 30), 3);
  write(String(data.year), EDGE - 4, 190, "220px 'Jersey 10'");
  write("Flight report", EDGE, 250, "600 44px Inter");
  write(way(data), EDGE, 298, "30px 'Public Sans'", SOFT);
  write("AERO", WIDE - EDGE, 96, "600 30px Inter", SOFT, "right");
  return canvas;
}

export default function Report({ book, logs, onClose, notify }) {
  const all = useMemo(() => years(logs), [logs]);
  const [year, setYear] = useState(() => firstYear(all));
  const [look] = useLook();
  const [picture, setPicture] = useState(null);
  const shown = useRef(null);
  useBack(true, onClose);
  const data = useMemo(() => report(book, logs, year), [book, logs, year]);
  useEffect(() => {
    let wanted = true;
    draw(data, look)
      .then((canvas) => {
        if (!wanted) return;
        shown.current.getContext("2d").drawImage(canvas, 0, 0);
        setPicture(canvas);
      })
      .catch((e) => console.error(e));
    return () => (wanted = false);
  }, [data, look]);

  async function give(how) {
    haptic();
    try {
      // toBlob waits until the page has nothing else to do, which can take seconds.
      const bytes = Uint8Array.from(atob(picture.toDataURL("image/png").split(",")[1]), (c) => c.charCodeAt(0));
      const name = `Aero-${year}.png`;
      if (how === "copy") {
        await window.aero.copyPicture(bytes);
        return notify("Copied");
      }
      if (!window.aero) {
        const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([bytes], { type: "image/png" })), download: name });
        link.click();
        return setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
      if (!android) return (await window.aero.savePicture(name, bytes)) && notify("Saved");
      await window.aero.exportFile(name, bytes);
      if (how === "share") return await window.aero.shareFile(name);
      if ((await window.aero.saveFile(name)).saved) notify("Saved");
    } catch (e) {
      notify(e.message);
    }
  }
  const label = `${year}: ${count(data.rides)} workouts, ${count(data.hours)} hours, ${data.built} built, ${data.finds.length} found`;
  return (
    <div className="sp-page sp-report" data-pad-content>
      <div className="sp-kinds">
        {all.slice(0, 5).map((one) => (
          <button key={one} type="button" aria-pressed={one === year} onClick={() => (haptic(), setYear(one))}>
            {one}
          </button>
        ))}
        <button type="button" aria-label="Close the flight report" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <canvas ref={shown} width={WIDE} height={HIGH} role="img" aria-label={label} />
      <div className="sp-acts">
        {window.aero && (
          <button type="button" className="sp-side" disabled={!picture} onClick={() => give(android ? "save" : "copy")}>
            {android ? "Save" : "Copy"}
          </button>
        )}
        <button type="button" className="sp-main" disabled={!picture} onClick={() => give(android ? "share" : "save")}>
          {android ? "Share" : "Save"}
        </button>
      </div>
    </div>
  );
}
