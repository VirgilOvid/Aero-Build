import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { averages, perMinute, powerLine, rowsSoFar } from "./review.mjs";
import { partsOf } from "./training.mjs";

/** Whether both are steps of a ramp. The chart has no gap between them. */
export const joined = (a, b) =>
  !!b && a.name === b.name && Math.max(a.durationSec, b.durationSec) <= 30 && Math.abs(a.pctFtp - b.pctFtp) <= 3;

export const ZONES = {
  1: {
    id: 1,
    short: "Z1",
    name: "Recovery",
    color: "#77777a",
    pctMin: 0,
    pctMax: 54,
  },
  2: {
    id: 2,
    short: "Z2",
    name: "Endurance",
    color: "#1c67e3",
    pctMin: 55,
    pctMax: 75,
  },
  3: {
    id: 3,
    short: "Z3",
    name: "Tempo and sweet spot",
    color: "#609af6",
    pctMin: 76,
    pctMax: 94,
  },
  4: {
    id: 4,
    short: "Z4",
    name: "Threshold",
    color: "#fa8c87",
    pctMin: 95,
    pctMax: 105,
  },
  5: {
    id: 5,
    short: "Z5",
    name: "VO2 max",
    color: "#f64137",
    pctMin: 106,
    pctMax: 120,
  },
  6: {
    id: 6,
    short: "Z6",
    name: "Anaerobic",
    color: "#c41d14",
    pctMin: 121,
    pctMax: 150,
  },
  7: {
    id: 7,
    short: "Z7",
    name: "Sprint",
    color: "#8f0f08",
    pctMin: 151,
    pctMax: 220,
  },
};
/** The lines beside the power, which is white. */
export const LINES = { hr: "#ff6b62", rpm: "#7cb5ff" };
/** The mark of such a line, before the name of what it shows. */
export const Key = ({ line }) => <span className="chart-key" style={{ background: LINES[line] }} aria-hidden="true" />;
/** The bottom of their axis. They share it, because both are per minute. */
const SLOW = 40;

/** The watts of a zone. Each starts right after the one before. */
export function zoneWatts({ id, pctMax }, ftp) {
  const top = (percent) => Math.round((ftp * percent) / 100);
  const from = id === 1 ? 0 : top(ZONES[id - 1].pctMax) + 1;
  return id === 7 ? from + "+" : `${from}–${top(pctMax)}`;
}

// Timer formatting
// ============================================================================
export const formatTime = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0)
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
};

// Interval profile with a wattage axis
// ============================================================================
// The ride screen renders more often than the ride changes.
export const IntervalProfileChart = memo(function IntervalProfileChart({
  intervals = [],
  ftp = 200,
  intensityScale = 100,
  height = 110,
  mode = "compact", // 'live' | 'compact' | 'plain' (PowerChart.jsx has the scale)
  top, // Its watts at the top, for 'plain'
  elapsedSec = 0,
  currentIdx = 0,
  tracePoints = [],
  line = null, // The ridden power after the ride, as [second, watts]
  pulse = null, // The same for heart rate and cadence (perMinute)
  did = null, // After the ride: what was ridden between two seconds, as { watts, hr, rpm }
  className = "",
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const hideTimer = useRef(null);
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  const plotWrapRef = useRef(null);
  const [dims, setDims] = useState({
    w: 600,
    // "100%" is measured below.
    h: mode === "live" ? 280 : Number(height) || 110,
  });

  // Measure actual pixel dimensions so SVG viewBox renders at exact 1:1 pixel ratio (never stretched)
  useEffect(() => {
    const el = plotWrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setDims({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, [mode, height]);

  const totalSec = useMemo(
    () => intervals.reduce((acc, b) => acc + b.durationSec, 0) || 1,
    [intervals],
  );
  const plotW = Math.max(1, dims.w);
  const plotH = Math.max(10, dims.h);

  // Enrich blocks with startSec, endSec, actual target watts, and exact pixel geometry
  const enrichedBlocks = useMemo(() => {
    let accSec = 0;
    return intervals.map((b, idx) => {
      const startSec = accSec;
      const endSec = accSec + b.durationSec;
      accSec = endSec;
      const watts = Math.round((ftp * b.pctFtp * intensityScale) / 10000);
      const effectivePct = Math.round((b.pctFtp * intensityScale) / 100);
      const xPct = (startSec / totalSec) * 100;
      const wPct = (b.durationSec / totalSec) * 100;
      return {
        ...b,
        idx,
        startSec,
        endSec,
        watts,
        effectivePct,
        xPct,
        wPct,
      };
    });
  }, [intervals, ftp, intensityScale, totalSec]);

  const maxWatts = useMemo(() => {
    if (top) return top;
    const highest = Math.max(
      ftp * 1.28,
      ...enrichedBlocks.map((b) => b.watts * 1.12),
    );
    return Math.ceil(highest / 10) * 10;
  }, [enrichedBlocks, ftp, top]);

  // Compute de-overlapped right-axis wattage labels (actual interval wattages + FTP)
  const rightAxisLabels = useMemo(() => {
    if (mode === "plain") return [];
    const uniqueWatts = Array.from(
      new Set(enrichedBlocks.filter((b) => !b.free).map((b) => b.watts)),
    ).sort((a, b) => b - a);
    const items = [
      {
        watts: ftp,
        isFtp: true,
        yPct: Math.max(4, Math.min(96, 100 - (ftp / maxWatts) * 100)),
      },
    ];
    uniqueWatts.forEach((w) => {
      if (Math.abs(w - ftp) <= 4) return;
      items.push({
        watts: w,
        isFtp: false,
        yPct: Math.max(4, Math.min(96, 100 - (w / maxWatts) * 100)),
      });
    });

    const minGapPx = mode === "compact" ? 14 : mode === "live" ? 20 : 16;
    const minGapPct = (minGapPx / Math.max(10, plotH)) * 100;
    const kept = [items[0]];
    const others = items.slice(1).sort((a, b) => b.watts - a.watts);
    for (const candidate of others) {
      if (mode === "compact" && kept.length >= 3) break;
      const collides = kept.some(
        (k) => Math.abs(k.yPct - candidate.yPct) < minGapPct,
      );
      if (!collides) kept.push(candidate);
    }
    return kept.sort((a, b) => a.yPct - b.yPct);
  }, [enrichedBlocks, ftp, maxWatts, plotH, mode]);

  // A ramp is many short blocks. The details are of the whole interval.
  const parts = useMemo(() => partsOf(intervals), [intervals]);
  const hovered = hoveredIdx !== null ? enrichedBlocks[hoveredIdx] : null;
  const part = hovered && parts.find((p) => hovered.startSec < p.end);
  const steps = part ? enrichedBlocks.filter((b) => b.startSec >= part.start && b.endSec <= part.end) : [];
  const ends = steps.length > 1 ? [steps[0], steps.at(-1)] : steps;
  const range = (key) => [...new Set(ends.map((b) => b[key]))].join("–");
  const live = mode === "live";
  const soFar = useMemo(() => (live ? rowsSoFar(tracePoints) : []), [live, tracePoints]);
  const { watts, hr, rpm } = !part ? {} : did ? did(part.start, part.end) : averages(soFar.slice(part.start, part.end));
  const ridden = [watts != null && watts + " W", hr != null && hr + " bpm", rpm != null && rpm + " rpm"].filter(Boolean).join(" • ");
  // Heart rate and cadence, with their axis on the left. A ride has it from the start, so nothing moves later.
  const [power, lines] = useMemo(() => {
    if (!live) return [line, pulse];
    const step = Math.max(3, Math.ceil((1.5 * totalSec) / plotW));
    return [powerLine(soFar, step), perMinute(soFar, step)];
  }, [live, soFar, line, pulse, totalSec, plotW]);
  const all = lines ? [...lines.hr, ...lines.rpm] : [];
  const fast = Math.max(200, ...all.flat().map(([, value]) => value + 5));
  const minuteY = (value) => plotH * (1 - (Math.min(fast, Math.max(SLOW, value)) - SLOW) / (fast - SLOW));
  const leftAxis = all.length || live ? (plotH < 50 ? [60, 180] : plotH < 150 ? [60, 120, 180] : [60, 90, 120, 150, 180]) : null;
  const middle = part ? (50 * (part.start + part.end)) / totalSec : 50;
  const playheadX = (elapsedSec / totalSec) * plotW;
  const hoveredYPct = hovered ? 100 - (hovered.watts / maxWatts) * 100 : null;
  const hoveredYPx = hoveredYPct !== null ? (hoveredYPct / 100) * plotH : null;
  const gutterWidth = mode === "compact" ? "w-12" : "w-16";

  return (
    <div
      className={`relative flex items-stretch w-full select-none ${mode === "live" ? "h-full min-h-0" : ""} ${className}`}
      style={mode === "live" ? undefined : { height }}
      // After a touch, browsers can also report a mouse that leaves.
      onMouseLeave={() => hideTimer.current || setHoveredIdx(null)}
    >
      {leftAxis && (
        <div className="axis axis-minute relative w-7 shrink-0 mr-1.5 tabular" title="Heart rate and cadence, per minute">
          {all.length > 0 &&
            leftAxis.map((value) => (
              <div key={value} className="absolute right-0 -translate-y-1/2 leading-none text-[10px] font-semibold text-[#A1A7B8]" style={{ top: minuteY(value) }}>
                {value}
              </div>
            ))}
        </div>
      )}
      {/* MAIN SVG PLOT AREA (1:1 PIXEL RATIO VIA RESIZEOBSERVER) */}
      <div ref={plotWrapRef} className="relative flex-1 h-full min-h-0">
        {/* The details leave the other intervals in view, to compare them. */}
        {hovered && (
          <div
            className="pointer-events-none absolute z-30 glass-2 rounded-xl px-3 py-2 shadow-2xl border border-white/25 min-w-[155px] w-max whitespace-nowrap"
            style={{
              left: middle + "%",
              [mode === "compact" ? "top" : "bottom"]: "calc(100% + 6px)",
              // Never wider than the chart, so the same part of it is above the interval.
              transform: `translate(${-middle}%, 0)`,
            }}
          >
            <div className="flex items-baseline justify-between gap-2 tabular">
              <span className="text-base font-extrabold text-white">
                {range("watts")} W
              </span>
              <span className="text-[11px] font-bold text-cyan-300">
                {range("effectivePct")}% FTP
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: ZONES[hovered.zone]?.color }}
              />
              <span className="text-[11px] font-semibold text-white/90 truncate">
                {hovered.name}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/10 text-[#A1A7B8]">
                {ZONES[hovered.zone]?.short}
              </span>
              <span className="ml-auto text-[11px] text-[#A1A7B8] tabular">{formatTime(part.durationSec)}</span>
            </div>
            {ridden && <div className="ridden text-[11px] font-semibold text-white mt-0.5 tabular">Ridden: {ridden}</div>}
          </div>
        )}

        <svg
          viewBox={`0 0 ${plotW} ${plotH}`}
          width={plotW}
          height={plotH}
          className={"w-full h-full block overflow-visible" + (line ? " with-ride" : "")}
        >
          {/* Horizontal Gridlines for Plotted Wattages */}
          {rightAxisLabels.map((lbl, idx) => {
            const yPx = (lbl.yPct / 100) * plotH;
            return (
              <line
                key={idx}
                x1={0}
                y1={yPx}
                x2={plotW}
                y2={yPx}
                stroke={
                  lbl.isFtp
                    ? "rgba(255,255,255,0.42)"
                    : "rgba(255,255,255,0.08)"
                }
                strokeWidth={lbl.isFtp ? 1.25 : 1}
                strokeDasharray={lbl.isFtp ? "6 5" : "3 5"}
              />
            );
          })}

          {/* Interval Bars */}
          {enrichedBlocks.map((b) => {
            if (b.free) return null; // Nothing planned
            const hPx = Math.max(4, (b.watts / maxWatts) * plotH);
            const yPx = plotH - hPx;
            const xPx = (b.xPct / 100) * plotW;
            const full = (b.wPct / 100) * plotW;
            const short = joined(b, intervals[b.idx + 1]);
            const wPx = Math.max(0.1, short ? full : full - Math.min(1.5, full * 0.12));
            const isHovered = steps.includes(b);
            const zColor = ZONES[b.zone]?.color || "#1c67e3";
            let fillOpacity = !line ? 0.82 : b.missed ? 0.16 : 0.45;
            if (mode === "live") {
              fillOpacity =
                b.idx < currentIdx ? 0.26 : b.idx === currentIdx ? 0.95 : 0.68;
            }
            if (isHovered && !line) fillOpacity = 1;

            return (
              <rect
                key={b.idx}
                x={xPx}
                y={yPx}
                width={wPx}
                height={hPx}
                rx={short ? 0 : Math.min(3, wPx * 0.1)}
                shapeRendering={short ? "crispEdges" : undefined}
                fill={zColor}
                fillOpacity={fillOpacity}
                stroke={isHovered && steps.length === 1 ? "#FFFFFF" : "none"}
                strokeWidth={1.5}
                className="cursor-crosshair transition-opacity duration-150"
                onPointerEnter={(e) => e.pointerType === "mouse" && setHoveredIdx(b.idx)}
                onClick={(e) => {
                  e.stopPropagation();
                  setHoveredIdx(b.idx);
                  // A finger never leaves the chart, so hide the details later.
                  clearTimeout(hideTimer.current);
                  hideTimer.current = e.nativeEvent.pointerType !== "mouse" && setTimeout(() => {
                    hideTimer.current = null;
                    setHoveredIdx(null);
                  }, 3000);
                }}
              />
            );
          })}

          {/* The outline of a highlighted ramp */}
          {steps.length > 1 && (
            <path
              fill="none"
              style={{ stroke: "#fff" }}
              strokeWidth={1.5}
              d={
                steps.map((b, i) => {
                  const y = plotH - Math.max(4, (b.watts / maxWatts) * plotH);
                  return `${i ? "L" : `M${(b.xPct / 100) * plotW},${plotH}L`}${(b.xPct / 100) * plotW},${y}H${((b.xPct + b.wPct) / 100) * plotW}`;
                }).join("") + `V${plotH}Z`
              }
              className="pointer-events-none"
            />
          )}

          {/* A dark edge keeps them apart from the intervals behind them. */}
          {["rpm", "hr"].map((name) => {
            const d = (lines?.[name] ?? []).map((line) => "M" + line.map(([sec, value]) => `${((sec / totalSec) * plotW).toFixed(1)},${minuteY(value).toFixed(1)}`).join("L")).join("");
            return (
              <g key={name} fill="none" strokeLinejoin="round" strokeLinecap="round" className="pointer-events-none">
                <path d={d} stroke="#000" strokeOpacity={0.55} strokeWidth={4} />
                <path d={d} stroke={LINES[name]} strokeWidth={1.75} />
              </g>
            );
          })}

          {power && (
            <polyline
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={live ? 2 : power.length > plotW / 2 ? 1.25 : 2}
              strokeLinejoin="round"
              points={power.map(([sec, watts]) => `${(sec / totalSec) * plotW},${plotH - Math.min(plotH - 1, (watts / maxWatts) * plotH)}`).join(" ")}
              className="pointer-events-none"
            />
          )}

          {/* Horizontal Dashed Reference Line to Right Axis on Hover */}
          {hovered && hoveredYPx !== null && (
            <line
              x1={(hovered.xPct / 100) * plotW}
              y1={hoveredYPx}
              x2={plotW}
              y2={hoveredYPx}
              stroke="#FFFFFF"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              className="pointer-events-none"
            />
          )}

          {mode === "live" && (
            <line
              x1={playheadX}
              y1={0}
              x2={playheadX}
              y2={plotH}
              stroke="#34D399"
              strokeWidth={2.2}
              className="pointer-events-none"
            />
          )}
        </svg>
      </div>

      {/* DEDICATED RIGHT-SIDE ACTUAL WATTAGE AXIS GUTTER */}
      {mode !== "plain" && <div
        className={`axis relative ${gutterWidth} shrink-0 border-l border-white/10 ml-1.5 tabular`}
      >
        {rightAxisLabels.map((lbl, idx) => (
          <div
            key={idx}
            className={`absolute left-1.5 -translate-y-1/2 leading-none whitespace-nowrap ${
              lbl.isFtp
                ? "text-[10px] font-extrabold text-white/95"
                : "text-[10px] font-semibold text-[#A1A7B8]"
            }`}
            style={{ top: `${lbl.yPct}%` }}
          >
            {lbl.isFtp
              ? mode === "compact"
                ? `${lbl.watts}W`
                : `FTP ${lbl.watts}W`
              : `${lbl.watts}W`}
          </div>
        ))}

        {/* Highlighted Right-Axis Wattage Pill on Hover */}
        {hovered && hoveredYPct !== null && (
          <div
            className="absolute left-0.5 right-0 -translate-y-1/2 z-20 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold text-[#090B10] shadow-lg text-center"
            style={{
              top: `${Math.max(6, Math.min(94, hoveredYPct))}%`,
              backgroundColor: ZONES[hovered.zone]?.color,
            }}
          >
            {hovered.watts}W
          </div>
        )}
      </div>}
    </div>
  );
});
