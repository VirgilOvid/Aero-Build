// The route of an outdoor activity on a map. On both calendars.
import React, { useEffect, useMemo, useState } from "react";
import { mapOf, tileUrl } from "./maps.mjs";

const known = new Map();
const [WIDTH, HEIGHT] = [320, 200];

/** `load` gets the places of an activity from Intervals.icu. Without a route there is no map. */
export function RouteMap({ id, load }) {
  const [points, setPoints] = useState(known.get(id));
  useEffect(() => {
    if (known.has(id)) return;
    const request = new AbortController();
    load(id, request.signal).then(
      (list) => {
        known.set(id, list);
        setPoints(list);
      },
      () => request.signal.aborted || setPoints([]),
    );
    return () => request.abort();
  }, [id]);
  const map = useMemo(() => points && mapOf(points, WIDTH, HEIGHT), [points]);
  if (points && !map) return null;
  return (
    <div className="route-map">
      <svg viewBox={map ? `0 0 ${map.size.join(" ")}` : `0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Route">
        {map && (
          <>
            <g>
              {map.tiles.map((tile) => (
                // A little larger, so that no gap shows between them. Without the internet, only the line shows.
                <image
                  key={tile.left + " " + tile.top}
                  href={tileUrl(map.zoom, tile)}
                  x={tile.left}
                  y={tile.top}
                  width={256.5}
                  height={256.5}
                  onError={(e) => (e.currentTarget.style.display = "none")}
                />
              ))}
            </g>
            <polyline points={map.line.map((at) => at.map((n) => n.toFixed(1)).join()).join(" ")} vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {map && (
        <button type="button" onClick={() => window.aero.openKeyPage("OpenStreetMap").catch(() => {})}>
          © OpenStreetMap
        </button>
      )}
    </div>
  );
}
