// Desktop mini player. The main HUD owns the ride and all hardware commands.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bluetooth, Check, ChevronsRight, GripVertical, Heart, Maximize2, Minus, Pause, Play, Plus } from "lucide-react";
import { Bars } from "./Desk.jsx";
import { formatTime } from "./IntervalProfileChart";
import { miniLayout, miniTimeline } from "./miniLayout.mjs";
import { RidePaused } from "./RidePaused.jsx";
import { Logo } from "./space/look.jsx";
import { MiniShip } from "./space/Flight.jsx";
import { wattsOf } from "./training.mjs";
import { useHeld } from "./useHeld.js";
import "./mini.css";

function Brand() {
  return (
    <span className="mini-brand">
      <Logo />
      Aero
    </span>
  );
}

function Chart({ intervals, totalSec, elapsedSec, profile, ride }) {
  const [minutes, setMinutes] = useState(5);
  const { scale, offset, marker, divided } = miniTimeline(totalSec, elapsedSec, minutes);
  const top = useMemo(() => intervals.reduce((high, part) => Math.max(high, part.pctFtp), 110) * 1.55, [intervals]);
  const spanLabel = divided ? minutes + " minutes per division" : "Whole workout";
  return (
    <div className="mini-plot">
      <div className="mini-track" style={{ width: scale * 100 + "%", left: offset + "%" }}>
        <Bars intervals={intervals} top={top} />
      </div>
      {divided && <div className="mini-ticks" />}
      <div className="mini-marker" style={{ left: marker + "%" }} />
      {profile.useSpace && (
        <div className="mini-ship" style={{ "--progress": marker + "%" }} aria-hidden="true">
          <MiniShip moving={ride.isPlaying} />
        </div>
      )}
      <Brand />
      <button
        type="button" className="mini-zoom" aria-label={"Chart scale: " + spanLabel}
        title={spanLabel + " · Change scale"}
        onClick={() => setMinutes(minutes === 5 ? 15 : minutes === 15 ? 0 : 5)}
      >
        {minutes ? minutes + "m" : "All"}
      </button>
    </div>
  );
}

function Sensor({ name, label, value, heart }) {
  return (
    <div className={"mini-card mini-sensor mini-" + name}>
      <span>{heart && <Heart size="0.9em" fill="currentColor" aria-hidden="true" />}{label}</span>
      <b>{value ?? "–"}</b>
    </div>
  );
}

function Mini(props) {
  const { view, part, partLeft, elapsedSec, totalSec, watts, targetWatts, intensityPct, ftp, zone,
    ride, hw, message, waiting, ask, inRamp, unpaired, act, onClose, remaining, ends, onToggleTotal } = props;
  const [size, setSize] = useState(() => miniLayout(view.innerWidth, view.innerHeight));
  const [intervalLeft, setIntervalLeft] = useState(true);
  const [adjust, setAdjust] = useState(false);
  useLayoutEffect(() => {
    const resize = () => setSize(miniLayout(view.innerWidth, view.innerHeight));
    view.addEventListener("resize", resize);
    resize();
    return () => view.removeEventListener("resize", resize);
  }, [view]);

  const main = unpaired ? "Connect" : ride.isPlaying ? "Pause" : ride.hasPoints ? "Resume" : "Start";
  const Icon = unpaired ? Bluetooth : ride.isPlaying ? Pause : Play;
  const note = ask || hw.message || (!ride.isPlaying && !waiting && (ride.fault || unpaired || ride.autoHint || ride.releasing) && message);
  const next = part.next && wattsOf(part.next, ftp, intensityPct).replace(/ W$/, "");
  const step = part.at + "/" + part.of;
  const stepName = part.name ? part.name + " · " : "";
  const brief = size.mode === "stack" || size.mode === "chart";
  const less = useHeld(() => act("less"), intensityPct <= 50);
  const more = useHeld(() => act("more"), intensityPct >= 150);
  const action = (label, content, run, disabled = false) => (
    <button type="button" aria-label={label} title={label} onClick={run} disabled={disabled}>{content}</button>
  );
  return (
    <main
      className="aero-mini" data-layout={size.mode} style={{ fontSize: size.unit }}
      onDoubleClick={(e) => { if (!e.target.closest("button,.mini-grip")) onClose(); }}
    >
      <div className="mini-grip" title="Drag to move Aero"><GripVertical /></div>
      <Brand />
      <Chart {...props} />
      <RidePaused waiting={waiting} />
      <button type="button" className="mini-card mini-target" aria-label="Adjust intensity" aria-expanded={adjust}
        title="Adjust intensity" onClick={() => setAdjust(!adjust)}>
        <span>Target</span>
        <b>{targetWatts}<em>W</em></b>
        <small>{zone.short}{intensityPct !== 100 && " · " + intensityPct + "%"}</small>
      </button>
      <button type="button" className="mini-card mini-total" title="Toggle time left and time ridden" onClick={onToggleTotal}>
        <span>{remaining ? "▴ Left" : "▾ Ridden"}</span>
        <b>{formatTime(remaining ? totalSec - elapsedSec : elapsedSec)}</b>
        <small>{ends && "Ends " + ends}</small>
      </button>
      <button type="button" className="mini-card mini-interval" title={stepName + "Step " + step + " · Toggle interval time"}
        onClick={() => setIntervalLeft(!intervalLeft)}>
        <span>{intervalLeft ? "▾" : "▴"} Interval</span>
        <b className={part.durationSec >= 3600 ? "mini-long" : ""}>{formatTime(intervalLeft ? partLeft : elapsedSec - part.start)}</b>
        <small>{stepName}{!brief && "Step "}{step}</small>
      </button>
      <div className="mini-card mini-next" title={part.next ? next + " W · " + formatTime(part.next.durationSec) + " · " + part.next.name : "Last interval"}>
        <span>Next</span>
        <b className={next?.length > 4 ? "mini-long" : ""}>{next || "–"}{next && <em>W</em>}</b>
        <small>{part.next ? formatTime(part.next.durationSec) + " · " + part.next.name : "Last interval"}</small>
      </div>
      <div className="mini-sensors">
        <Sensor name="watts" label="Watts" value={watts} />
        <Sensor name="rpm" label="RPM" value={hw.state.rpm} />
        <Sensor name="bpm" label="BPM" heart value={hw.state.hr} />
      </div>
      <div className="mini-keys">
        {action(main, <Icon fill={unpaired ? "none" : "currentColor"} />, (e) => {
          e.currentTarget.blur(); // Or Enter would press it again.
          if (unpaired) ride.settings();
          else ride.toggle();
        }, ride.releasing)}
        {inRamp ? action("Done", <Check />, () => act("right")) :
          action("Skip", <ChevronsRight />, () => act("right"), !part.next)}
        {action("Add one minute", "+1 min", () => act("left"))}
      </div>
      <button type="button" className="mini-expand" title="Expand" aria-label="Expand" onClick={onClose}><Maximize2 /></button>
      {adjust && (
        <div className="mini-adjust" role="group" aria-label="Workout intensity">
          <button type="button" aria-label="Less intensity" title="Less intensity" {...less}><Minus /></button>
          {action("Intensity " + intensityPct + "%, back to 100%", intensityPct + "%", () => act("reset"))}
          <button type="button" aria-label="More intensity" title="More intensity" {...more}><Plus /></button>
          {action("Close intensity controls", <Check />, () => setAdjust(false))}
        </div>
      )}
      {note && <p role="status" title={note}>{note}</p>}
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
