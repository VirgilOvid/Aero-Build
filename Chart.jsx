// A line over time. The mouse, a finger or the arrow keys show the value of a day.
import React, { useEffect, useRef, useState } from "react";

const DAY = 86400000;
const at = (day) => Date.parse(day);
const HEIGHT = 168;
const PAD = { top: 26, right: 10, bottom: 24, left: 38 };

export const shortDate = (day, today) =>
  new Date(day + "T12:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

/** Round numbers around the values, at least `least` apart. */
function scale(values, least) {
  const middle = (Math.min(...values) + Math.max(...values)) / 2;
  const half = Math.max(least, Math.max(...values) - Math.min(...values)) / 2;
  const step = [5, 10, 20, 25, 50, 100, 200].find((n) => (half * 2) / n <= 3) ?? 500;
  const from = Math.floor((middle - half) / step) * step;
  const to = Math.ceil((middle + half) / step) * step;
  return { from, to, ticks: Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step) };
}

/** Months, or days in a short time. As many as fit. */
function dates(from, to, most, today) {
  const days = (at(to) - at(from)) / DAY;
  if (days < 62) {
    const step = Math.max(1, Math.ceil(days / Math.min(most, 4)));
    return Array.from({ length: Math.floor(days / step) + 1 }, (_, i) => {
      const day = new Date(at(from) + i * step * DAY).toISOString().slice(0, 10);
      return [day, shortDate(day, today)];
    });
  }
  const months = [];
  let [year, month] = from.split("-").map(Number);
  for (;;) {
    if (++month > 12) [year, month] = [year + 1, 1];
    const day = `${year}-${String(month).padStart(2, "0")}-01`;
    if (day > to) break;
    months.push([day, month === 1 ? String(year) : shortDate(day, day).replace(/[\d.\s]+/g, ""), month]);
  }
  // The same months every year.
  const step = [1, 2, 3, 4, 6, 12, 24].find((n) => months.length / n <= most) ?? 48;
  return months.filter(([day, , month]) => ((+day.slice(0, 4) % 4) * 12 + month - 1) % step === 0);
}

/** `points` and `dots` are lists of { day, value }. With `steps` a value stays until the
 * next one. `text` says a point in words, as [value, day]. */
export function Chart({ label, from, today, points, dots, steps, least = 20, text }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [shown, show] = useState(null);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const list = dots ?? points;
  const { from: low, to: high, ticks } = scale([...list, ...points].map((p) => p.value), least);
  const span = Math.max(DAY, at(today) - at(from));
  const x = (day) => PAD.left + ((at(day) - at(from)) / span) * (width - PAD.left - PAD.right);
  const y = (value) => PAD.top + ((high - value) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const path = points
    .map(({ day, value }, i) => (i ? (steps ? `H${x(day)}V${y(value)}` : `L${x(day)},${y(value)}`) : `M${x(day)},${y(value)}`))
    .join("");
  const active = shown === null ? null : Math.min(shown, list.length - 1);
  const [value, when] = text(list[active ?? list.length - 1]);

  function point(e) {
    const day = at(from) + ((e.clientX - box.current.getBoundingClientRect().left - PAD.left) / (width - PAD.left - PAD.right)) * span;
    const gap = (p) => Math.abs(at(p.day) - day);
    const past = list.findLastIndex((p) => at(p.day) <= day + DAY / 2);
    show(steps ? Math.max(0, past) : list.reduce((best, p, i) => (gap(p) < gap(list[best]) ? i : best), 0));
  }
  function key(e) {
    const last = list.length - 1;
    const to = { ArrowLeft: (active ?? last + 1) - 1, ArrowRight: (active ?? last) + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(Math.max(0, Math.min(last, to)));
  }
  const mark = active !== null && list[active];
  return (
    <div
      ref={box}
      className="chart"
      style={{ height: HEIGHT }}
      tabIndex={0}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={list.length - 1}
      aria-valuenow={active ?? list.length - 1}
      aria-valuetext={value + ", " + when}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={() => show(null)}
      onKeyDown={key}
      onBlur={() => show(null)}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true">
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="chart-grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text x={PAD.left - 8} y={y(tick)} dy="0.35em" textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          {dates(from, today, Math.floor((width - PAD.left) / 62), today).map(([day, name]) => (
            <text key={day} x={x(day)} y={HEIGHT - 5} textAnchor={x(day) > width - 30 ? "end" : x(day) < PAD.left + 15 ? "start" : "middle"}>
              {name}
            </text>
          ))}
          {mark && <line className="chart-cross" x1={x(mark.day)} x2={x(mark.day)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />}
          {dots?.map(({ day, value }, i) => <circle key={i} className="chart-dot" cx={x(day)} cy={y(value)} r={4} />)}
          <path className="chart-line" d={path} />
          {mark && <circle className="chart-mark" cx={x(mark.day)} cy={y(mark.value)} r={5} />}
          {!mark && points.length > 0 && <circle className="chart-mark" cx={x(points.at(-1).day)} cy={y(points.at(-1).value)} r={5} />}
        </svg>
      )}
      {mark && (
        <span className="chart-tip" style={x(mark.day) > width / 2 ? { right: width - x(mark.day) - 4 } : { left: x(mark.day) - 4 }}>
          <b>{value}</b> {when}
        </span>
      )}
    </div>
  );
}
