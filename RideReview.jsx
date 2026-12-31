// After the ride: the plan with the power that was ridden on top, a sentence, and a table
// of the intervals. review.mjs has the rules.
import React, { useEffect, useMemo, useState } from "react";
import { IntervalProfileChart, Key } from "./IntervalProfileChart";
import { intervalRows, reviewRide } from "./review.mjs";
import { recordings } from "./services.mjs";
import "./review.css";

const time = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

/** `ride` has samples, workout and ftp. `table` also lists the intervals. Without anything
 * to compare, it's `other`. */
export function RideReview({ ride, height = 110, table, other = null }) {
  const review = useMemo(() => ride && reviewRide(ride), [ride]);
  if (!review) return other;
  const { chart, line, pulse, did, text, intervals } = review;
  const rows = table ? intervalRows(intervals) : [];
  const beats = rows.some((row) => row.hr);
  return (
    <div className="review">
      {text && <p className="review-text">{text}</p>}
      <IntervalProfileChart intervals={chart} line={line} pulse={pulse} did={did} ftp={ride.ftp} height={height} mode="compact" />
      <p className="review-key">
        {chart.some((block) => !block.free) && (
          <span>
            <i /> Planned
          </span>
        )}
        <span>
          <Key /> Ridden
        </span>
        {pulse.hr.length > 0 && (
          <span>
            <Key line="hr" /> Heart rate
          </span>
        )}
        {pulse.rpm.length > 0 && (
          <span>
            <Key line="rpm" /> Cadence
          </span>
        )}
      </p>
      {rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Interval</th>
              <th scope="col">Time</th>
              <th scope="col">Planned</th>
              <th scope="col">Ridden</th>
              {beats && <th scope="col">Heart</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <th scope="row">{rows.length < intervals.length ? row.count + " ×" : i + 1}</th>
                <td>{time(row.seconds)}</td>
                <td>{row.target} W</td>
                <td>
                  {row.held === false && <em>−{Math.round(100 * (1 - row.watts / row.target))}%</em>} {row.watts == null ? "—" : row.watts + " W"}
                </td>
                {beats && <td>{row.hr ? row.hr + " bpm" : "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** The recording of a ride as RideReview wants it: undefined while it's read, and null
 * if there is none on this device. */
export function useRecording(log, ftp) {
  const [ride, setRide] = useState();
  useEffect(() => {
    let current = true;
    recordings("get", log.id)
      .catch(() => null)
      .then((found) => current && setRide(found?.samples?.length ? { ...found, ftp: log.ftp ?? ftp } : null));
    return () => {
      current = false;
    };
  }, [log.id]);
  return ride;
}
