// The charts of Progress. The mouse, a finger or the arrow keys show a value.
import React, { useEffect, useRef, useState } from "react";

const DAY = 86400000;
const at = (day) => Date.parse(day);
const HEIGHT = 168;
// The same edges in every chart: the numbers start at the left one, the lines end at the right one.
const PAD = { top: 26, right: 0, bottom: 24, left: 44 };

export const shortDate = (day, today) =>
  new Date(day + "T12:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

/** Round numbers around the values, at least `least` apart, and none below 0 if no value is. */
function scale(values, least) {
  const middle = (Math.min(...values) + Math.max(...values)) / 2;
  const half = Math.max(least, Math.max(...values) - Math.min(...values)) / 2;
  const step = [5, 10, 20, 25, 50, 100, 200].find((n) => (half * 2) / n <= 3) ?? 500;
  const low = Math.floor((middle - half) / step) * step;
  const from = Math.min(...values) < 0 ? low : Math.max(0, low);
  const to = Math.ceil((middle + half) / step) * step;
  return { from, to, ticks: Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step) };
}

/** Months, or days in a short time. As many as fit. */
function dates(from, to, most, today) {
  const days = (at(to) - at(from)) / DAY;
  if (days < 62) {
    const step = Math.max(1, Math.ceil(days / Math.max(1, Math.min(most, 5) - 1)));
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

/** Round numbers from 0 up. */
function upTo(most) {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((n) => most / n <= 4) ?? 5000;
  const ticks = Array.from({ length: Math.max(1, Math.ceil(most / step)) + 1 }, (_, i) => i * step);
  return { from: 0, to: ticks.at(-1), ticks };
}

/** What every chart has: the lines, the names below, and the value that the mouse, a finger
 * or the arrow keys point at. `spots` say where each value is, from 0 to 1, and `names` gives
 * [spot, name] for as many as fit. `children` draws with { x, y, active, width }. */
function Plot({ label, spots, scale: { from: low, to: high, ticks }, unit = "", names, text, past, zero, children }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [shown, show] = useState(null);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const room = width - PAD.left - PAD.right;
  const x = (spot) => PAD.left + spot * room;
  const y = (value) => PAD.top + ((high - value) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const last = spots.length - 1;
  const active = shown === null ? null : Math.min(shown, last);
  const [value, when] = text(active ?? last);

  function point(e) {
    const at = (e.clientX - box.current.getBoundingClientRect().left - PAD.left) / room;
    const gap = (spot) => Math.abs(spot - at);
    show(past ? Math.max(0, spots.findLastIndex((spot) => spot <= at + 1e-6)) : spots.reduce((best, spot, i) => (gap(spot) < gap(spots[best]) ? i : best), 0));
  }
  function key(e) {
    const to = { ArrowLeft: (active ?? last + 1) - 1, ArrowRight: (active ?? last) + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(Math.max(0, Math.min(last, to)));
  }
  const at = active !== null && x(spots[active]);
  return (
    <div
      ref={box}
      className="chart"
      style={{ height: HEIGHT }}
      tabIndex={0}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={active ?? last}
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
              <line className={zero && !tick ? "chart-zero" : "chart-grid"} x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text x={0} y={y(tick)} dy="0.35em">
                {String(tick).replace("-", "−") + unit}
              </text>
            </g>
          ))}
          {names(Math.max(1, Math.floor(room / 62))).map(([spot, name]) => (
            <text key={spot} x={Math.min(width - 22, x(spot))} y={HEIGHT - 5} textAnchor="middle">
              {name}
            </text>
          ))}
          {children({ x, y, active, room })}
        </svg>
      )}
      {at !== false && (
        <span className="chart-tip" style={at > width / 2 ? { right: width - at - 4 } : { left: at - 4 }}>
          <b>{value}</b> {when}
        </span>
      )}
    </div>
  );
}
const Cross = ({ at }) => <line className="chart-cross" x1={at} x2={at} y1={PAD.top} y2={HEIGHT - PAD.bottom} />;

/** `points` and `dots` are lists of { day, value }. With `steps` a value stays until the
 * next one. `text` says a point in words, as [value, day]. */
export function Chart({ label, from, today, points, dots, steps, zero, least = 20, text }) {
  const list = dots ?? points;
  const span = Math.max(DAY, at(today) - at(from));
  const spot = (day) => (at(day) - at(from)) / span;
  return (
    <Plot
      label={label}
      spots={list.map(({ day }) => spot(day))}
      scale={scale([...list, ...points].map((p) => p.value).concat(zero ? 0 : []), least)}
      names={(most) => dates(from, today, most, today).map(([day, name]) => [spot(day), name])}
      text={(i) => text(list[i])}
      past={steps}
      zero={zero}
    >
      {({ x, y, active }) => {
        const [px, py] = [({ day }) => x(spot(day)), ({ value }) => y(value)];
        const mark = active !== null ? list[active] : points.at(-1);
        return (
          <>
            {active !== null && <Cross at={px(mark)} />}
            {dots?.map((dot, i) => <circle key={i} className="chart-dot" cx={px(dot)} cy={py(dot)} r={4} />)}
            <path
              className="chart-line"
              d={points.map((p, i) => (i ? (steps ? `H${px(p)}V${py(p)}` : `L${px(p)},${py(p)}`) : `M${px(p)},${py(p)}`)).join("")}
            />
            {mark && <circle className="chart-mark" cx={px(mark)} cy={py(mark)} r={5} />}
          </>
        );
      }}
    </Plot>
  );
}

/** Columns side by side. Each of `bars` is { name, parts }, from the bottom up. */
export function Columns({ label, unit, bars, text }) {
  const count = bars.length;
  const middle = (i) => (i + 0.5) / count;
  return (
    <Plot
      label={label}
      spots={bars.map((_, i) => middle(i))}
      scale={upTo(Math.max(...bars.map(({ parts }) => parts.reduce((a, b) => a + b, 0))))}
      names={(most) => {
        const step = Math.ceil(count / most);
        return bars.flatMap(({ name }, i) => ((count - 1 - i) % step ? [] : [[middle(i), name]]));
      }}
      unit={unit}
      text={(i) => text(bars[i])}
    >
      {({ x, y, active, room }) => {
        const wide = Math.max(3, Math.min(24, (room / count) * 0.66));
        return bars.map(({ parts }, i) => {
          const filled = parts.map((part, k) => [part, k]).filter(([part]) => part > 0);
          let sum = 0;
          return (
            <g key={i} opacity={active === null || active === i ? 1 : 0.45}>
              {filled.map(([part, k], n) => {
                const bottom = y(sum);
                const top = y((sum += part));
                // 2 px of the ground between two parts, and a round end on the last one.
                const height = Math.max(1, bottom - top - (n < filled.length - 1 ? 2 : 0));
                const round = n === filled.length - 1 ? Math.min(4, height, wide / 2) : 0;
                const left = x(middle(i)) - wide / 2;
                return (
                  <path
                    key={k}
                    className={"chart-part-" + k}
                    d={`M${left},${bottom}v${round - height}q0,${-round} ${round},${-round}h${wide - 2 * round}q${round},0 ${round},${round}v${height - round}z`}
                  />
                );
              })}
            </g>
          );
        });
      }}
    </Plot>
  );
}

/** About as far from each other on the curve, in seconds. */
const NAMED = [1, 5, 30, 120, 720, 3600];
const FEWER = [1, 30, 300, 3600];
/** The best power for each time: `rows` are { seconds, name, now, ever } with { watts }. */
export function Curve({ label, rows, text }) {
  const place = (seconds) => Math.log(seconds / rows[0].seconds) / Math.log(rows.at(-1).seconds / rows[0].seconds);
  const line = ({ x, y }, of) =>
    rows.flatMap((row) => (row[of] ? [`${x(place(row.seconds))},${y(row[of].watts)}`] : [])).join("L");
  return (
    <Plot
      label={label}
      spots={rows.map(({ seconds }) => place(seconds))}
      scale={upTo(Math.max(...rows.map(({ ever }) => ever.watts)))}
      names={(most) => rows.filter(({ seconds }) => (most < 5 ? FEWER : NAMED).includes(seconds)).map(({ seconds, name }) => [place(seconds), name])}
      text={(i) => text(rows[i])}
    >
      {(at) => {
        const row = rows[at.active];
        const [x, now] = [row && at.x(place(row.seconds)), line(at, "now")];
        return (
          <>
            {row && <Cross at={x} />}
            <path className="chart-line chart-before" d={"M" + line(at, "ever")} />
            {now && <path className="chart-line" d={"M" + now} />}
            {row && <circle className="chart-mark chart-before" cx={x} cy={at.y(row.ever.watts)} r={5} />}
            {row?.now && <circle className="chart-mark" cx={x} cy={at.y(row.now.watts)} r={5} />}
          </>
        );
      }}
    </Plot>
  );
}
