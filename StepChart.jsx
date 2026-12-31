// The chart of a workout that is being made. A step can be picked, and the marks on it change
// its power and its length. The list below it does all that without a pointer too.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { clock, ridden, toBlocks } from "./custom.mjs";
import { span } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { zone } from "./power.mjs";
import { minuteSteps, topWatts, wattSteps } from "./scale.mjs";

const from = (share) => share * 100 + "%";
export const colorOf = (pct) => ZONES[zone(pct)].color;

/** `onChange(key, values)` while a mark moves, and `onDone` before and after that. */
export function StepChart({ steps, ftp, picked, onPick, onChange, onDone }) {
  const plot = useRef(null);
  const [size, setSize] = useState({ width: 300, height: 200 });
  useEffect(() => {
    const measure = () => {
      const { width, height } = plot.current?.getBoundingClientRect() ?? {};
      if (width && height) setSize({ width, height });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(plot.current);
    return () => watch.disconnect();
  }, []);

  const [held, hold] = useState(null); // The scale stays while a mark moves.
  const [at, setAt] = useState(0); // Which round of a repeat has the marks
  const { rides, bars, length } = useMemo(() => {
    let time = 0;
    const rides = ridden(steps).map((one) => {
      const start = time;
      time += one.step.sec;
      return { ...one, start, end: time };
    });
    let x = 0;
    const bars = toBlocks(steps).map(([, sec, pct]) => ({ x: (x += sec) - sec, sec, pct }));
    return { rides, bars, length: time };
  }, [steps]);
  const total = held?.total ?? (length || 1);
  const top = held?.top ?? topWatts(bars.map(({ pct }) => ({ pctFtp: pct })), ftp);
  const y = (pct) => Math.min(1, (pct * ftp) / 100 / top);

  const on = rides.filter(({ step, group }) => step.key === picked || group?.key === picked);
  const single = on.length > 0 && on[0].step.key === picked;
  const marked = single ? (on.find((one) => one === rides[at]) ?? on[0]) : null;

  function pick(e) {
    const box = plot.current.getBoundingClientRect();
    const time = ((e.clientX - box.left) / box.width) * total;
    const index = rides.findIndex(({ end }) => time < end);
    if (index < 0) return;
    setAt(index);
    onPick(rides[index].step.key);
  }
  function grab(e, way) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = plot.current.getBoundingClientRect();
    setAt(rides.indexOf(marked));
    onDone();
    hold({ way, top, total, x: e.clientX, y: e.clientY, step: marked.step, perSec: box.width / total, perPct: (box.height * ftp) / 100 / top });
  }
  function drag(e) {
    if (!held) return;
    const { way, step, perSec, perPct } = held;
    if (way === "length") {
      // The rounds before it get longer too.
      const more = (e.clientX - held.x) / perSec / ((marked?.round ?? 0) + 1);
      const unit = [5, 15, 30, 60].find((n) => n * perSec >= 3) ?? 60;
      const sec = Math.max(5, Math.round((step.sec + more) / unit) * unit);
      return onChange(step.key, { sec });
    }
    const pct = Math.round(step[way] + (held.y - e.clientY) / perPct);
    onChange(step.key, step.from === step.to ? { from: pct, to: pct } : { [way]: pct });
  }
  function release() {
    if (!held) return;
    hold(null);
    onDone();
  }
  const Mark = (way, left, bottom, label) => (
    <span
      key={way}
      className="step-mark"
      data-way={way === "length" ? "length" : "power"}
      title={label}
      style={{ left: from(Math.min(1, left)), bottom: from(bottom) }}
      onPointerDown={(e) => grab(e, way)}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
      onClick={(e) => e.stopPropagation()}
    />
  );

  const watts = wattSteps(top, size.height);
  const minutes = total / 60;
  return (
    <div className="power-chart step-chart" aria-hidden="true">
      <div className="power-watts">
        {watts.map((w) => (
          <span key={w} style={{ bottom: from(w / top) }}>
            {w}
          </span>
        ))}
      </div>
      <div className="power-plot" ref={plot} onClick={pick}>
        {watts.map((w) => (
          <i key={w} style={{ bottom: from(w / top) }} />
        ))}
        <svg viewBox={`0 0 ${total} 1000`} preserveAspectRatio="none">
          {bars.map(({ x, sec, pct }, i) => (
            <rect key={i} x={x} y={1000 * (1 - y(pct))} width={sec} height={1000 * y(pct)} fill={colorOf(pct)} shapeRendering="crispEdges" />
          ))}
          {/* Between the steps */}
          {rides.slice(1).map(({ start }, i) => (
            <rect key={"gap" + i} x={start} y="0" width={(1.5 * total) / size.width} height="1000" className="step-gap" />
          ))}
        </svg>
        {on.map(({ start, end }) => (
          <b key={start} className="step-on" style={{ left: from(start / total), width: from((end - start) / total) }} />
        ))}
        <div className="power-ftp" style={{ bottom: from(ftp / top) }}>
          <span>
            FTP
            <br />
            {ftp} W
          </span>
        </div>
        {marked && (
          <>
            {marked.step.from === marked.step.to
              ? Mark("from", (marked.start + marked.end) / 2 / total, y(marked.step.from), "Power")
              : [Mark("from", marked.start / total, y(marked.step.from), "Power"), Mark("to", marked.end / total, y(marked.step.to), "Power")]}
            {Mark("length", marked.end / total, y(Math.min(marked.step.from, marked.step.to)) / 2, "Length")}
            {held && (
              <output className="step-now" style={{ left: from(Math.min(0.92, Math.max(0.08, (marked.start + marked.end) / 2 / total))) }}>
                <b>{clock(marked.step.sec)}</b> {powerText(marked.step, ftp).join(" • ")}
              </output>
            )}
          </>
        )}
      </div>
      <div className="power-time">
        {length > 0 &&
          minuteSteps(minutes, size.width).map((m) => (
            <span key={m} style={{ left: from(m / minutes) }}>
              {span(m)}
            </span>
          ))}
      </div>
    </div>
  );
}

const ends = (a, b) => (a === b ? String(a) : `${a}–${b}`);
export const wattsOf = (pct, ftp) => Math.round((pct * ftp) / 100);
/** The power of a step, in % of FTP and in watts. */
export const powerText = ({ from, to }, ftp) => [ends(Math.round(from), Math.round(to)) + "%", ends(wattsOf(from, ftp), wattsOf(to, ftp)) + " W"];
