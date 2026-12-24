// A planned workout with its scale: watts on the left, the rider's FTP on the right, and
// the time below. See scale.mjs.
import React, { useEffect, useRef, useState } from "react";
import { Bars, span } from "./Desk.jsx";
import { IntervalProfileChart } from "./IntervalProfileChart";
import { minuteSteps, topWatts, wattSteps } from "./scale.mjs";

const from = (share) => share * 100 + "%";

/** `height` is in pixels, or fills the frame. `still` is for a card: only the shape and the
 * watts, and no details of a block. */
export const PowerChart = React.memo(function PowerChart({ intervals, ftp, scale = 100, height, still, className = "" }) {
  const plot = useRef(null);
  const [size, setSize] = useState({ width: 300, height: height || 150 });
  useEffect(() => {
    if (still) return;
    // The last measurement can come after the chart is gone.
    const el = plot.current;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width && height) setSize({ width, height });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [still]);
  const top = topWatts(intervals, ftp, scale);
  const minutes = intervals.reduce((n, b) => n + b.durationSec, 0) / 60;
  const watts = wattSteps(top, size.height);
  return (
    <div className={"power-chart " + className} style={height && { height }} aria-hidden={still}>
      <div className="power-watts">
        {watts.map((w) => (
          <span key={w} style={{ bottom: from(w / top) }}>
            {w}
          </span>
        ))}
      </div>
      <div className="power-plot" ref={plot}>
        {watts.map((w) => (
          <i key={w} style={{ bottom: from(w / top) }} />
        ))}
        {still ? (
          <Bars intervals={intervals} top={(100 * top) / ftp} />
        ) : (
          <IntervalProfileChart intervals={intervals} ftp={ftp} intensityScale={scale} height="100%" mode="plain" top={top} />
        )}
        <div className="power-ftp" style={{ bottom: from(ftp / top) }}>
          <span>
            FTP
            <br />
            {ftp} W
          </span>
        </div>
      </div>
      {!still && (
        <div className="power-time">
          {minuteSteps(minutes, size.width).map((m) => (
            <span key={m} style={{ left: from(m / minutes) }}>
              {span(m)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});
