// The desktop's ride as a small window over all others, for a film on the same screen.
// It belongs to the page of the ride, which goes on behind it (desktop/mini.ts).
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bluetooth, Check, FastForward, Maximize2, Pause, Play } from "lucide-react";
import { Bars } from "./Desk.jsx";
import { formatTime } from "./IntervalProfileChart";
import "./mini.css";
import { requiredMetric } from "./motion.mjs";
import { useBars } from "./rideBars.mjs";
import { wattsOf } from "./training.mjs";

const Box = ({ label, value, unit, name = "", color }) => (
  <div className={"mini-box " + name}>
    <span>{label}</span>
    <b className={String(value).length > 5 ? "long" : ""} style={{ color }}>
      {value}
      {unit && <i>{unit}</i>}
    </b>
  </div>
);

function Mini({ view, intervals, part, partLeft, elapsedSec, totalSec, watts, targetWatts, intensityPct, ftp, zone, lock, ride, hw, message, inRamp, unpaired, act, onClose }) {
  const { state: s } = hw;
  const [bars] = useBars(ride.isPlaying && !inRamp, view);
  const grip = useRef(null);
  const says = hw.message || (!ride.isPlaying && message);
  const soon = ride.isPlaying && partLeft <= 10 && part.next;
  const measured = requiredMetric(s.route) === "watts";
  // Any place without a button moves the window.
  function hold(e) {
    if (e.button || e.target.closest("button")) return;
    grip.current = { x: view.screenX - e.screenX, y: view.screenY - e.screenY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  const move = (e) => grip.current && view.moveTo(grip.current.x + e.screenX, grip.current.y + e.screenY);
  const drop = () => (grip.current = null);
  const button = (label, content, run, more) => (
    <button type="button" className="btn" aria-label={label} title={label} onClick={run} {...more}>
      {content}
    </button>
  );
  const main = unpaired ? "Connect" : ride.isPlaying ? "Pause" : ride.hasPoints ? "Resume" : "Start";
  const Icon = unpaired ? Bluetooth : ride.isPlaying ? Pause : Play;
  return (
    <main className="desk mini" data-bars={bars} onPointerDown={hold} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} onDoubleClick={(e) => e.target.closest("button") || onClose()}>
      {says && <p role="status">{says}</p>}
      <div className="mini-boxes">
        <Box label="Heart rate" value={s.hr ?? "–"} />
        <Box name="power" label="Power" value={watts ?? "–"} unit="W" color={ride.isPlaying && watts != null ? lock.color : undefined} />
        <Box name="target" label={measured ? `Target ${zone.short}` : "Target"} value={targetWatts} unit="W" />
        <Box name="time" label={soon ? "Next " + wattsOf(part.next, ftp, intensityPct) : `Step ${part.at} of ${part.of}`} value={formatTime(partLeft)} />
        <Box label="Cadence" value={s.rpm ?? "–"} />
      </div>
      <div className="mini-foot">
        <span className="mini-plot">
          <Bars intervals={intervals} />
          <i style={{ left: (100 * elapsedSec) / totalSec + "%" }} />
        </span>
        <span>{formatTime(totalSec - elapsedSec)}</span>
        <div className="mini-keys">
          {button("5% easier", "−5%", () => act("down"))}
          {button(`Intensity ${intensityPct}%, back to 100%`, intensityPct + "%", () => act("reset"))}
          {button("5% harder", "+5%", () => act("up"))}
          <button type="button" className="btn go" disabled={ride.releasing} onClick={() => (unpaired ? ride.settings() : ride.toggle())}>
            <Icon fill={unpaired ? "none" : "currentColor"} /> {main}
          </button>
          {inRamp ? button("Done", <Check />, () => act("right")) : button("Skip", <FastForward />, () => act("right"), { disabled: !part.next })}
          {button("Expand", <Maximize2 />, onClose)}
        </div>
      </div>
    </main>
  );
}

export default function MiniRide(props) {
  const [view, setView] = useState(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    const page = window.open("about:blank", "aero-mini");
    if (!page) return close.current();
    const { document: doc } = page;
    doc.write("<!doctype html><title>Aero</title>");
    doc.close();
    for (const { name, value } of document.documentElement.attributes) doc.documentElement.setAttribute(name, value);
    // The rules themselves: a blank page can't load Aero's files.
    const style = doc.createElement("style");
    const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
    const isFont = (rule) => rule instanceof CSSFontFaceRule;
    style.textContent = rules.filter((rule) => !isFont(rule)).map((rule) => rule.cssText).join("\n");
    doc.head.append(style);
    // So the page of the ride loads the fonts for it. Until then the text has the system's.
    for (const { style: font, parentStyleSheet } of rules.filter(isFont)) {
      const [, file] = /url\("?([^")]+)/.exec(font.getPropertyValue("src"));
      fetch(new URL(file, parentStyleSheet.href ?? location.href))
        .then((sent) => sent.arrayBuffer())
        .then((data) => {
          const name = font.getPropertyValue("font-family").replaceAll('"', "");
          doc.fonts.add(new page.FontFace(name, data, { weight: font.getPropertyValue("font-weight") || "400" }));
        })
        .catch(() => {});
    }
    // The system can close it too.
    const closed = () => close.current();
    page.addEventListener("pagehide", closed);
    setView(page);
    return () => {
      page.removeEventListener("pagehide", closed);
      page.close();
    };
  }, []);
  return view && createPortal(<Mini {...props} view={view} />, view.document.body);
}
